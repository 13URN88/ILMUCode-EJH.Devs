"""Supabase Postgres persistence for the published application's public schema."""
from __future__ import annotations

import hashlib
import logging
import math
import os
import secrets
from contextlib import closing
from datetime import date, datetime, timedelta
from pathlib import Path
from urllib.parse import urlsplit
from uuid import UUID, uuid4

from .core import Account, AppError, MYT, require, utc
from .auth import PROPOSAL_SESSION_GRACE
from .services.community import event_message_text
from .services.events import organiser_fields, registration_cutoff
from .services.files import Files


BASE = Path(__file__).resolve().parent
logger = logging.getLogger(__name__)
SESSION_LIFETIME = 12 * 60 * 60


def _iso(value):
    return value.isoformat() if value is not None else None


def _uuid(value, message="Invalid identifier."):
    try:
        return UUID(str(value))
    except (ValueError, TypeError, AttributeError):
        raise AppError(message) from None


class SupabaseDatabase:
    """A direct server-side connection to the project's Supabase Postgres database."""

    def __init__(self):
        self.database_url = os.getenv("DATABASE_URL", "").strip()

    def connect(self):
        if not self.database_url:
            logger.error("DATABASE_URL is missing.")
            raise AppError("The database is unavailable. Try again shortly.", 503)
        import psycopg
        from psycopg.rows import dict_row

        try:
            return psycopg.connect(
                self.database_url,
                row_factory=dict_row,
                connect_timeout=10,
                sslmode="require",
            )
        except (psycopg.OperationalError, psycopg.ProgrammingError) as exc:
            logger.error("Supabase database connection failed (%s). Check DATABASE_URL and database availability.",
                         type(exc).__name__)
            raise AppError("The database is unavailable. Try again shortly.", 503) from exc

    def transaction(self, write=False):
        class Transaction:
            def __enter__(_self):
                _self.connection = self.connect()
                _self.transaction = _self.connection.transaction()
                _self.transaction.__enter__()
                return _self.connection

            def __exit__(_self, *args):
                try:
                    return _self.transaction.__exit__(*args)
                finally:
                    _self.connection.close()

        return Transaction()

    def initialize(self):
        if not self.database_url:
            raise RuntimeError("Set DATABASE_URL to the Supabase Postgres connection string.")
        with closing(self.connect()) as db, db.transaction():
            base_tables = db.execute(
                "SELECT to_regclass('public.events') AS events, "
                "to_regclass('public.profiles') AS profiles, "
                "to_regclass('public.user_sessions') AS user_sessions"
            ).fetchone()
            if not all(base_tables.values()):
                raise RuntimeError("Run the supplied Supabase SQL in the project before starting the app.")
            extension = (BASE / "supabase_extensions.sql").read_text(encoding="utf-8")
            db.execute(extension, prepare=False)

    def catalog(self):
        with closing(self.connect()) as db:
            campuses = db.execute(
                "SELECT campus_code, name, state, longitude, latitude "
                "FROM public.campuses ORDER BY name"
            ).fetchall()
            categories = db.execute(
                "SELECT category_name FROM public.event_categories ORDER BY category_name"
            ).fetchall()
        return {
            "campuses": [[r["campus_code"], r["name"], r["state"], float(r["longitude"]), float(r["latitude"])]
                         for r in campuses],
            "categories": [r["category_name"] for r in categories],
        }

    def owner_email(self, event_id):
        with closing(self.connect()) as db:
            row = db.execute(
                "SELECT u.email FROM public.events e JOIN auth.users u ON u.id=e.owner_user_id "
                "WHERE e.event_id=%s", (event_id,)
            ).fetchone()
            return row["email"] if row else None


class SupabaseAccounts:
    def __init__(self, db):
        self.db = db

    @staticmethod
    def _token_hash(token):
        return hashlib.sha256(token.encode()).hexdigest()

    def ensure_profile(self, auth_user_id, name=""):
        self.db.execute(
            "INSERT INTO public.profiles (user_id, display_name) VALUES (%s, %s) "
            "ON CONFLICT (user_id) DO UPDATE SET display_name=CASE "
            "WHEN public.profiles.display_name='' AND excluded.display_name<>'' "
            "THEN excluded.display_name ELSE public.profiles.display_name END",
            (_uuid(auth_user_id), name.strip()[:90]),
        )

    def login_supabase_user(self, email, auth_user_id, name=""):
        require(isinstance(email, str) and email.strip() and "@" in email,
                "Supabase Auth returned an invalid email address.", 503)
        user_id = _uuid(auth_user_id, "Supabase Auth returned an invalid user ID.")
        if not name:
            auth_user = self.db.execute(
                "SELECT email, raw_user_meta_data->>'display_name' AS display_name "
                "FROM auth.users WHERE id=%s", (user_id,),
            ).fetchone()
            if auth_user:
                name = auth_user["display_name"] or auth_user["email"].split("@", 1)[0]
        self.ensure_profile(user_id, name)
        token = secrets.token_urlsafe(32)
        self.db.execute(
            "INSERT INTO public.user_sessions (user_id, token_hash, expires_at) "
            "VALUES (%s, %s, now() + (%s * interval '1 second'))",
            (user_id, self._token_hash(token), SESSION_LIFETIME),
        )
        return token

    def current(self, token):
        row = self.db.execute(
            "SELECT s.user_id::text AS id, p.role FROM public.user_sessions s "
            "JOIN public.profiles p ON p.user_id=s.user_id "
            "WHERE s.token_hash=%s AND s.expires_at>now() AND s.revoked_at IS NULL",
            (self._token_hash(token or ""),),
        ).fetchone()
        require(row, "Sign in to continue.", 401)
        return Account(row["id"], row["role"])

    def extend_proposal_session(self, token, user_id):
        row = self.db.execute(
            "UPDATE public.user_sessions AS s "
            "SET expires_at=GREATEST(s.expires_at, clock_timestamp() + (%s * interval '1 second')) "
            "FROM public.profiles p WHERE s.user_id=p.user_id AND p.role='student' "
            "AND s.token_hash=%s AND p.user_id=%s AND s.expires_at>clock_timestamp() AND s.revoked_at IS NULL "
            "RETURNING CEIL(EXTRACT(EPOCH FROM (s.expires_at - clock_timestamp())))::int AS remaining",
            (PROPOSAL_SESSION_GRACE, self._token_hash(token), _uuid(user_id)),
        ).fetchone()
        require(row, "Sign in as the student who opened this proposal to continue.", 401)
        return row["remaining"]

    def logout(self, token):
        self.db.execute(
            "UPDATE public.user_sessions SET revoked_at=now() "
            "WHERE token_hash=%s AND revoked_at IS NULL",
            (self._token_hash(token or ""),),
        )

    def revoke_sessions(self, user_id):
        self.db.execute("UPDATE public.user_sessions SET revoked_at=now() "
                        "WHERE user_id=%s AND revoked_at IS NULL", (user_id,))


class SupabaseService:
    def __init__(self, db, actor):
        self.db = db
        self.actor = actor

    def one(self, sql, *params):
        row = self.db.execute(sql, params).fetchone()
        return dict(row) if row else None

    def rows(self, sql, *params):
        return [dict(row) for row in self.db.execute(sql, params).fetchall()]

    def event(self, event_id):
        item = self.one(
            "SELECT e.*, c.state FROM public.events e "
            "JOIN public.campuses c ON c.campus_code=e.campus_code WHERE e.event_id=%s",
            event_id,
        )
        require(item and item["deleted_at"] is None and
                (item["status"] in {"Published", "Approved"} or self.actor.admin or
                 str(item["owner_user_id"]) == self.actor.id), "Event unavailable.", 404)
        if item["event_end_at"] is None:
            start = datetime.combine(item["event_date"], item["event_time"]).replace(tzinfo=MYT)
            item["event_end_at"] = start + timedelta(hours=2)
        return item

    def note(self, user_id, message):
        self.db.execute(
            "INSERT INTO public.notifications (user_id, message) VALUES (%s, %s)",
            (_uuid(user_id), message[:1000]),
        )

    def owned_file(self, key, kind):
        file_id = _uuid(key, f"Upload the {kind} first.")
        exists = self.one(
            "SELECT file_id FROM public.eventually_files WHERE file_id=%s AND owner_user_id=%s AND kind=%s",
            file_id, _uuid(self.actor.id), kind,
        )
        require(exists, f"Upload the {kind} first.")
        return file_id


class SupabaseDashboard(SupabaseService):
    def snapshot(self):
        uid = _uuid(self.actor.id)
        uid_text = str(uid)
        events = self.rows(
            "SELECT e.*, c.state FROM public.events e "
            "JOIN public.campuses c ON c.campus_code=e.campus_code "
            "WHERE e.deleted_at IS NULL AND (e.status IN ('Published','Approved') "
            "OR e.owner_user_id=%s OR %s) ORDER BY e.event_date, e.event_time, e.event_id",
            uid, self.actor.admin,
        )
        event_ids = [str(row["event_id"]) for row in events]
        history = {}
        if event_ids:
            for row in self.rows(
                "SELECT h.event_id, h.action, h.reason, h.occurred_at, h.actor_name "
                "FROM public.event_history h WHERE h.event_id = ANY(%s) "
                "ORDER BY h.occurred_at, h.history_id", event_ids,
            ):
                history.setdefault(row["event_id"], []).append({
                    "action": row["action"], "reason": row["reason"],
                    "at": _iso(row["occurred_at"]), "actor": row["actor_name"],
                })
        event_data = []
        for row in events:
            starts_at = datetime.combine(row["event_date"], row["event_time"]).replace(tzinfo=MYT)
            end_at = row["event_end_at"] or (starts_at + timedelta(hours=2))
            if end_at.tzinfo is None:
                end_at = end_at.replace(tzinfo=MYT)
            status = "Published" if row["status"] == "Approved" else row["status"]
            paper_name = self.one(
                "SELECT filename FROM public.eventually_files WHERE file_id=%s",
                row["proposal_file_id"],
            ) if row["proposal_file_id"] else None
            event_data.append({
                "id": str(row["event_id"]),
                "owner": str(row["owner_user_id"]) if row["owner_user_id"] else None,
                "status": status,
                "university": row["campus_code"],
                "state": row["state"],
                "starts": utc(starts_at),
                "ends": utc(end_at),
                "registration_closes_at": utc(registration_cutoff(starts_at)),
                "formUrl": row["registration_url"],
                "title": row["title"],
                "category": row["category_name"],
                "association": row["association"],
                "venue": row["venue"],
                "date": row["event_date"].isoformat(),
                "time": row["event_time"].strftime("%H:%M"),
                "contact": row["contact"] if self.actor.admin or str(row["owner_user_id"]) == uid_text else "",
                "eligibility": row["eligibility"],
                "description": row["description"],
                "capacity": row["capacity"],
                "occupied": row["occupied"],
                "fee": float(row["fee"]),
                "qrKey": str(row["qr_file_id"]) if row["qr_file_id"] else "",
                "fileKey": str(row["proposal_file_id"]) if row["proposal_file_id"] else "",
                "paper": paper_name["filename"] if paper_name else "",
                "history": history.get(str(row["event_id"]), []),
                "organiser_name": row["organiser_name"],
            })

        teams = self.rows(
            "SELECT t.team_id::text AS id, t.event_id, t.host_user_id::text AS host_id, "
            "t.name, t.capacity, t.join_mode, t.skills, t.about FROM public.eventually_teams t "
            "JOIN public.events e USING (event_id) WHERE e.deleted_at IS NULL "
            "AND e.event_date >= (now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date "
            "AND (e.status IN ('Published','Approved') OR e.owner_user_id=%s OR %s) "
            "ORDER BY t.created_at, t.team_id", uid, self.actor.admin,
        )
        members = self.rows(
            "SELECT m.team_id::text AS team_id, m.user_id::text AS user_id, m.status, m.joined_at "
            "FROM public.eventually_team_members m JOIN public.eventually_teams t USING (team_id) "
            "JOIN public.events e USING (event_id) "
            "WHERE e.event_date >= (now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date "
            "AND (m.status='approved' OR (NOT %s AND (m.user_id=%s OR t.host_user_id=%s))) "
            "ORDER BY m.joined_at, m.user_id", self.actor.admin, uid, uid,
        )
        team_messages = self.rows(
            "SELECT m.message_id::text AS id, m.team_id::text AS team_id, "
            "m.sender_user_id::text AS sender_id, m.body, m.created_at "
            "FROM public.eventually_team_messages m JOIN public.eventually_teams t USING (team_id) "
            "JOIN public.events e USING (event_id) WHERE e.event_date >= "
            "(now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date AND EXISTS ("
            "SELECT 1 FROM public.eventually_team_members mine "
            "WHERE mine.team_id=m.team_id AND mine.user_id=%s AND mine.status='approved') "
            "ORDER BY m.created_at, m.message_id", uid,
        )
        messages = self.rows(
            "SELECT message_id::text AS id, sender_user_id::text AS sender_id, "
            "recipient_user_id::text AS recipient_id, body, created_at, read_at "
            "FROM public.eventually_direct_messages WHERE sender_user_id=%s OR recipient_user_id=%s "
            "ORDER BY created_at, message_id", uid, uid,
        )
        participation = self.rows(
            "WITH pairs AS ("
            " SELECT b.user_id, b.event_id FROM public.bookmarks b WHERE b.user_id=%s"
            " UNION SELECT r.user_id, r.event_id FROM public.registrations r JOIN public.events e USING (event_id)"
            "   WHERE r.user_id=%s OR e.owner_user_id=%s"
            " UNION SELECT a.user_id, a.event_id FROM public.eventually_achievements a JOIN public.events e USING (event_id)"
            "   WHERE a.user_id=%s OR e.owner_user_id=%s OR a.verification_status='verified'"
            ") SELECT p.user_id::text AS user_id, p.event_id, b.created_at AS saved_at, "
            "r.status AS registration_status, r.registered_at, r.attendance_status, "
            "a.achievement_id::text AS achievement_id, a.result, a.certificate_file_id::text AS certificate, "
            "a.verification_status, a.verified_by::text AS verified_by, a.verified_at, a.reason "
            "FROM pairs p JOIN public.events e USING (event_id) "
            "LEFT JOIN public.bookmarks b USING (user_id, event_id) "
            "LEFT JOIN public.registrations r USING (user_id, event_id) "
            "LEFT JOIN public.eventually_achievements a USING (user_id, event_id) "
            "WHERE e.deleted_at IS NULL AND e.status IN ('Published','Approved') "
            "ORDER BY p.event_id, p.user_id",
            uid, uid, uid, uid, uid,
        )
        for row in participation:
            row["id"] = row.pop("achievement_id") or f"{row['user_id']}:{row['event_id']}"
            row["registration_reported"] = row["registered_at"] is not None
            row["registered_at"] = _iso(row["registered_at"])
            row["verified_at"] = _iso(row["verified_at"])
            row["saved_at"] = _iso(row["saved_at"])
            row["verification_status"] = row["verification_status"] or ""
            row["attendance_status"] = row["attendance_status"] or ""
            if row["user_id"] != uid_text and row["event_id"] not in {
                event["id"] for event in event_data if event["owner"] == uid_text
            } and row["verification_status"] != "verified":
                row.clear()
        participation = [row for row in participation if row]

        notifications = self.rows(
            "SELECT notification_id::text AS id, user_id::text, message, created_at, read_at "
            "FROM public.notifications WHERE user_id=%s ORDER BY created_at DESC, notification_id DESC LIMIT 200",
            uid,
        )
        notes = [{
            "id": row["id"], "user_id": row["user_id"], "message": row["message"],
            "is_read": row["read_at"] is not None, "created_at": _iso(row["created_at"]),
        } for row in notifications]
        unread = self.one(
            "SELECT count(*) AS n FROM public.notifications WHERE user_id=%s AND read_at IS NULL", uid,
        )["n"]

        related = {uid_text}
        related.update(str(row["owner"]) for row in event_data if row["owner"])
        related.update(row["host_id"] for row in teams)
        related.update(row["user_id"] for row in members)
        related.update(row["sender_id"] for row in messages)
        related.update(row["recipient_id"] for row in messages)
        related.update(row["sender_id"] for row in team_messages)
        related.update(row["user_id"] for row in participation)
        profile_rows = self.rows(
            "SELECT p.user_id::text AS id, p.display_name AS name, p.campus_code AS university, "
            "p.interests, p.skills, p.portfolio_notes AS portfolio, p.avatar_file_id::text AS avatar_url, "
            "p.linkedin_url, p.theme, p.updated_at, p.portfolio_visible, p.role, u.email "
            "FROM public.profiles p JOIN auth.users u ON u.id=p.user_id "
            "WHERE p.user_id=ANY(%s) OR p.portfolio_visible IS TRUE OR %s "
            "ORDER BY p.display_name, p.user_id", list(_uuid(value) for value in related), self.actor.admin,
        )
        profiles = []
        for row in profile_rows:
            full = self.actor.admin or row["id"] == uid_text or row["portfolio_visible"]
            profiles.append({
                "id": row["id"], "name": row["name"], "university": row["university"] or "",
                "interests": row["interests"] if full else "",
                "skills": row["skills"] if full else "",
                "portfolio": row["portfolio"] if full else "",
                "avatar_url": row["avatar_url"] if full else "",
                "linkedin_url": row["linkedin_url"] if full else "",
                "theme": row["theme"] or "dark", "updated_at": _iso(row["updated_at"]),
                "portfolio_visible": row["portfolio_visible"], "role": row["role"],
                "email": row["email"] if self.actor.admin else "",
            })
        me = next((row for row in profiles if row["id"] == uid_text), None)
        require(me, "Your Supabase profile is unavailable. Sign out and sign in again.", 403)
        return {
            "me": me,
            "events": event_data,
            "profiles": profiles,
            "teams": teams,
            "members": members,
            "messages": messages,
            "team_messages": team_messages,
            "participation": participation,
            "notes": notes,
            "unread": unread,
        }


class SupabaseEvents(SupabaseService):
    def post(self, b):
        old = self.event(b["id"]) if b.get("id") else None
        if old:
            admin_edit = self.actor.admin and old["status"] in {"Published", "Approved"}
            student_edit = (not self.actor.admin and str(old["owner_user_id"]) == self.actor.id and
                            old["status"] == "Needs amendments")
            require(admin_edit or student_edit, "This proposal cannot be edited.", 403)
        previous = {}
        if old:
            previous = {
                "title": old["title"], "university": old["campus_code"], "category": old["category_name"],
                "association": old["association"], "venue": old["venue"],
                "date": old["event_date"].isoformat(), "time": old["event_time"].strftime("%H:%M"),
                "contact": old["contact"],
                "organiser_name": old["organiser_name"],
                "eligibility": old["eligibility"], "description": old["description"],
                "capacity": old["capacity"], "fee": old["fee"],
                "qrKey": str(old["qr_file_id"]) if old["qr_file_id"] else "",
                "fileKey": str(old["proposal_file_id"]) if old["proposal_file_id"] else "",
                "formUrl": old["registration_url"],
            }
        data = previous.copy()
        for key in ("title", "university", "category", "association", "venue", "date", "time",
                    "eligibility", "description", "qrKey", "fileKey"):

            value = str(b.get(key, "") or "").strip()
            value = value[:1200 if key == "description" else 180]
            data[key] = value or previous.get(key, "")
        data.update(organiser_fields(b, previous, admin=self.actor.admin))
        campus = self.one("SELECT state FROM public.campuses WHERE campus_code=%s", data["university"])
        category = self.one("SELECT category_name FROM public.event_categories WHERE category_name=%s", data["category"])
        require(campus and category and all(data.get(key) for key in ("title", "venue", "description", "association")),
                "Check the event details.")
        require(len(data["title"]) <= 160, "The event title must be 160 characters or fewer.")
        try:
            starts = datetime.fromisoformat(data["date"] + "T" + data["time"])
            ends = datetime.fromisoformat(b["end"])
        except (KeyError, ValueError):
            raise AppError("Check the event dates and times.") from None
        require(starts.tzinfo is None and ends.tzinfo is None and ends > starts,
                "Check the event dates and times.")
        registration = str(b.get("formUrl", previous.get("formUrl", "")) or "").strip()
        link = urlsplit(registration)
        require((link.scheme == "https" and link.hostname and not link.username and not link.password)
                or not registration, "Enter an HTTPS registration URL.")
        qr_id = self.owned_file(data["qrKey"], "qr") if data["qrKey"] and data["qrKey"] != previous.get("qrKey") else (
            _uuid(data["qrKey"]) if data["qrKey"] else None
        )
        paper_id = self.owned_file(data["fileKey"], "paper") if data["fileKey"] and data["fileKey"] != previous.get("fileKey") else (
            _uuid(data["fileKey"]) if data["fileKey"] else None
        )
        try:
            capacity, fee = int(b.get("capacity", previous.get("capacity", 0))), float(b.get("fee", previous.get("fee", 0)))
        except (TypeError, ValueError, OverflowError):
            raise AppError("Invalid capacity or fee.") from None
        require(0 < capacity <= 5000 and math.isfinite(fee) and 0 <= fee <= 5000,
                "Invalid capacity or fee.")
        require(capacity >= (old["occupied"] if old else 0),
                "Capacity cannot be lower than the current registration count.")
        status = (old["status"] if old else "Published") if self.actor.admin else "Submitted"
        owner_id = _uuid(old["owner_user_id"]) if old and old["owner_user_id"] else _uuid(self.actor.id)
        event_id = str(old["event_id"]) if old else str(uuid4())
        profile = self.one("SELECT display_name FROM public.profiles WHERE user_id=%s", owner_id)
        owner_name = profile["display_name"] if profile else ""
        saved = self.one(
            "INSERT INTO public.events (event_id,title,description,campus_code,category_name,event_date,"
            "event_end_date,event_end_time,registration_deadline,event_time,venue,association,capacity,occupied,fee,eligibility,contact,status,"
            "owner_user_id,organiser_name,event_end_at,registration_url,qr_file_id,proposal_file_id) "
            "VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,0,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) "
            "ON CONFLICT (event_id) DO UPDATE SET title=excluded.title,description=excluded.description,"
            "campus_code=excluded.campus_code,category_name=excluded.category_name,event_date=excluded.event_date,"
            "event_end_date=excluded.event_end_date,event_end_time=excluded.event_end_time,"
            "registration_deadline=excluded.registration_deadline,event_time=excluded.event_time,venue=excluded.venue,"
            "association=excluded.association,capacity=excluded.capacity,fee=excluded.fee,eligibility=excluded.eligibility,"
            "contact=excluded.contact,organiser_name=excluded.organiser_name,"
            "status=excluded.status,event_end_at=excluded.event_end_at,"
            "registration_url=excluded.registration_url,qr_file_id=excluded.qr_file_id,"
            "proposal_file_id=excluded.proposal_file_id "
            "WHERE events.deleted_at IS NULL RETURNING event_id",
            event_id, data["title"], data["description"], data["university"], data["category"], starts.date(),
            ends.date(), ends.time(), registration_cutoff(starts).date(), starts.time(), data["venue"], data["association"], capacity, fee,
            data.get("eligibility", ""), data["contact"], status, owner_id, data["organiser_name"] or owner_name,
            ends.replace(tzinfo=MYT), registration,
            qr_id, paper_id,
        )
        require(saved, "Event unavailable.", 404)
        if qr_id:
            self.db.execute("UPDATE public.eventually_files SET event_id=%s WHERE file_id=%s", (event_id, qr_id))
        if paper_id:
            self.db.execute("UPDATE public.eventually_files SET event_id=%s WHERE file_id=%s", (event_id, paper_id))
        self.db.execute(
            "INSERT INTO public.event_history (event_id, action, actor_user_id, actor_name) "
            "VALUES (%s, %s, %s, %s)",
            (event_id, status if status in {"Published", "Approved"} else "Submitted", owner_id, owner_name),
        )
        return {"id": event_id}

    def decision(self, b):
        require(self.actor.admin, "Admin access required.", 403)
        event = self.event(b["id"])
        require(event["status"] in {"Submitted", "Needs amendments"} and
                b["status"] in {"Published", "Rejected", "Needs amendments"}, "Invalid review.")
        reason = str(b.get("reason", "") or "").strip()[:400]
        require(b["status"] != "Rejected" or reason, "Enter a reason for declining.")
        profile = self.one("SELECT display_name FROM public.profiles WHERE user_id=%s", _uuid(self.actor.id))
        updated = self.one("UPDATE public.events SET status=%s WHERE event_id=%s AND deleted_at IS NULL "
                           "RETURNING event_id", b["status"], b["id"])
        require(updated, "Event unavailable.", 404)
        self.db.execute(
            "INSERT INTO public.event_history (event_id, action, actor_user_id, actor_name, reason) "
            "VALUES (%s,%s,%s,%s,%s)",
            (b["id"], b["status"], _uuid(self.actor.id), profile["display_name"] if profile else "", reason),
        )
        if event["owner_user_id"]:
            self.note(event["owner_user_id"], f"{event['title']} · {b['status']}")

    def delete(self, b):
        require(self.actor.admin, "Admin access required.", 403)
        deleted = self.one("UPDATE public.events SET deleted_at=now() WHERE event_id=%s AND deleted_at IS NULL "
                           "RETURNING event_id", b["id"])
        require(deleted, "Event unavailable.", 404)


class SupabaseParticipation(SupabaseService):
    def track(self, b):
        event = self.event(b["id"])
        require(event["status"] in {"Published", "Approved"}, "Event unavailable.")
        self.db.execute(
            "INSERT INTO public.bookmarks (user_id,event_id) VALUES (%s,%s) ON CONFLICT DO NOTHING",
            (_uuid(self.actor.id), event["event_id"]),
        )

    def register(self, b):
        event = self.event(b["id"])
        locked = self.one(
            "SELECT event_date,event_time,status,registration_url,occupied,capacity FROM public.events "
            "WHERE event_id=%s AND deleted_at IS NULL FOR UPDATE", event["event_id"],
        )
        require(locked, "Event unavailable.", 404)
        starts = datetime.combine(locked["event_date"], locked["event_time"]).replace(tzinfo=MYT)
        require(locked["status"] in {"Published", "Approved"} and datetime.now(MYT) < registration_cutoff(starts),
                "Registration closes 2 minutes before the event starts.")
        require(locked["registration_url"], "External registration is unavailable.")
        status = "Waitlisted" if locked["occupied"] >= locked["capacity"] else "Registered"
        user_id = _uuid(self.actor.id)
        self.db.execute(
            "INSERT INTO public.bookmarks (user_id,event_id) VALUES (%s,%s) ON CONFLICT DO NOTHING",
            (user_id, event["event_id"]),
        )
        self.db.execute(
            "INSERT INTO public.registrations (user_id,event_id,status) VALUES (%s,%s,%s) "
            "ON CONFLICT (user_id,event_id) DO UPDATE SET status=CASE "
            "WHEN public.registrations.status='Attended' THEN 'Attended' ELSE excluded.status END",
            (user_id, event["event_id"], status),
        )
        return {"status": status}

    def untrack(self, b):
        event_id = str(b["id"])
        verified = self.one(
            "SELECT achievement_id FROM public.eventually_achievements WHERE user_id=%s AND event_id=%s "
            "AND verification_status='verified'", _uuid(self.actor.id), event_id,
        )
        require(not verified, "Verified achievements cannot be removed by participants.", 403)
        uid = _uuid(self.actor.id)
        self.db.execute("DELETE FROM public.registrations WHERE user_id=%s AND event_id=%s", (uid, event_id))
        self.db.execute("DELETE FROM public.bookmarks WHERE user_id=%s AND event_id=%s", (uid, event_id))
        self.db.execute("DELETE FROM public.eventually_achievements WHERE user_id=%s AND event_id=%s", (uid, event_id))

    def record(self, b):
        event = self.event(b["id"])
        require(utc(datetime.combine(event["event_date"], event["event_time"]).replace(tzinfo=MYT)) <= utc(),
                "This event has not started.")
        user_id = _uuid(self.actor.id)
        registration = self.one(
            "SELECT registered_at, attendance_status, status FROM public.registrations "
            "WHERE user_id=%s AND event_id=%s", user_id, event["event_id"],
        )
        require(registration, "Save the event first.")
        if b["op"] == "attendance":
            require(b.get("status") in {"Attended", "Not attended"}, "Invalid attendance.")
            status = "Attended" if b["status"] == "Attended" else (
                "Registered" if registration["status"] == "Attended" else registration["status"]
            )
            self.db.execute(
                "UPDATE public.registrations SET attendance_status=%s,status=%s "
                "WHERE user_id=%s AND event_id=%s",
                (b["status"], status, user_id, event["event_id"]),
            )
            return
        achievement = self.one(
            "SELECT achievement_id, verification_status FROM public.eventually_achievements "
            "WHERE user_id=%s AND event_id=%s", user_id, event["event_id"],
        )
        require(not achievement or achievement["verification_status"] != "verified",
                "Verified achievements cannot be replaced by participants.", 403)
        require(event["owner_user_id"] and str(event["owner_user_id"]) != self.actor.id,
                "An independent event organiser must verify the achievement.")
        result = str(b.get("result", "") or "").strip()[:200]
        require(result in {"Participation", "Finalist", "Winner"}, "Enter a valid achievement.")
        certificate_id = self.owned_file(b.get("certificate"), "certificate")
        self.db.execute(
            "INSERT INTO public.eventually_achievements (user_id,event_id,result,certificate_file_id) "
            "VALUES (%s,%s,%s,%s) ON CONFLICT (user_id,event_id) DO UPDATE SET "
            "result=excluded.result,certificate_file_id=excluded.certificate_file_id,"
            "verification_status='pending',verified_by=NULL,verified_at=NULL,reason=''",
            (user_id, event["event_id"], result, certificate_id),
        )
        self.note(event["owner_user_id"], "Achievement awaiting validation for " + event["title"])

    def validate(self, b):
        achievement = None
        user_id = None
        event_id = b.get("event_id")
        try:
            achievement_id = _uuid(b.get("id"))
            achievement = self.one(
                "SELECT * FROM public.eventually_achievements WHERE achievement_id=%s", achievement_id,
            )
            if achievement:
                user_id, event_id = achievement["user_id"], achievement["event_id"]
        except AppError:
            if ":" in str(b.get("id", "")):
                user, event_id_from_id = str(b["id"]).split(":", 1)
                user_id, event_id = _uuid(user), event_id or event_id_from_id
            else:
                raise AppError("Entry unavailable.", 404) from None
        if not achievement and user_id is None and event_id:
            user_id = _uuid(b.get("user", "")) if b.get("user") else None
        if not achievement and (not event_id or not user_id):
            raise AppError("Entry unavailable.", 404)
        event = self.event(event_id)
        require(str(event["owner_user_id"]) == self.actor.id and str(user_id) != self.actor.id and
                ("event_id" not in b or b["event_id"] == event_id) and
                event["status"] in {"Published", "Approved"} and event["event_end_at"] is not None and
                event["event_end_at"] <= datetime.now(event["event_end_at"].tzinfo),
                "Review unavailable.", 403)
        status = b.get("status")
        require(status in {"verified", "rejected"}, "Invalid decision.")
        result = str(b.get("result", "") or "").strip()
        registration = self.one(
            "SELECT registered_at FROM public.registrations WHERE user_id=%s AND event_id=%s",
            user_id, event_id,
        )
        if result:
            require(status == "verified" and registration and result in {"Participation", "Finalist", "Winner"},
                    "Invalid achievement.")
        else:
            require(achievement and achievement["verification_status"] == "pending", "Review unavailable.", 403)
            result = achievement["result"]
        profile = self.one("SELECT display_name FROM public.profiles WHERE user_id=%s", _uuid(self.actor.id))
        if achievement:
            self.db.execute(
                "UPDATE public.eventually_achievements SET result=%s,verification_status=%s,verified_by=%s,"
                "verified_at=now(),reason=%s WHERE achievement_id=%s",
                (result, status, _uuid(self.actor.id), str(b.get("reason", "") or "")[:400],
                 achievement["achievement_id"]),
            )
        else:
            self.db.execute(
                "INSERT INTO public.eventually_achievements (user_id,event_id,result,verification_status,verified_by,"
                "verified_at,reason) VALUES (%s,%s,%s,%s,%s,now(),%s) "
                "ON CONFLICT (user_id,event_id) DO UPDATE SET result=excluded.result,"
                "verification_status=excluded.verification_status,verified_by=excluded.verified_by,"
                "verified_at=excluded.verified_at,reason=excluded.reason",
                (user_id, event_id, result, status, _uuid(self.actor.id), str(b.get("reason", "") or "")[:400]),
            )
        self.note(user_id, f"Achievement {status} · {result}")


class SupabaseTeams(SupabaseService):
    def get(self, key):
        team = self.one(
            "SELECT t.* FROM public.eventually_teams t JOIN public.events e USING (event_id) "
            "WHERE t.team_id=%s AND e.status IN ('Published','Approved') AND e.deleted_at IS NULL "
            "AND e.event_date >= %s",
            _uuid(key, "Team unavailable."), datetime.now(MYT).date(),
        )
        require(team, "Team unavailable.", 404)
        return team

    def host(self, b):
        require(not self.actor.admin, "Administrators cannot host teams.", 403)
        event = self.event(b["event"])
        require(event["status"] in {"Published", "Approved"} and event["event_end_at"] and
                event["event_end_at"] > datetime.now(event["event_end_at"].tzinfo), "Choose a current event.")
        require(not self.one(
            "SELECT 1 AS found FROM public.eventually_team_members m "
            "JOIN public.eventually_teams t USING (team_id) "
            "WHERE m.user_id=%s AND m.status='approved' AND t.event_id=%s",
            _uuid(self.actor.id), event["event_id"],
        ), "Leave your current team for this event before hosting another one.", 409)
        try:
            capacity = int(b["capacity"])
        except (KeyError, TypeError, ValueError):
            raise AppError("Check the team details.") from None
        name = str(b.get("name", "") or "").strip()
        mode = b.get("mode")
        require(2 <= capacity <= 20 and name and mode in {"open", "request"}, "Check the team details.")
        result = self.one(
            "INSERT INTO public.eventually_teams (event_id,host_user_id,name,capacity,join_mode,skills,about) "
            "VALUES (%s,%s,%s,%s,%s,%s,%s) RETURNING team_id::text AS id",
            event["event_id"], _uuid(self.actor.id), name[:60], capacity, mode,
            str(b.get("skills", "") or "")[:400], str(b.get("about", "") or "")[:500],
        )
        self.db.execute(
            "INSERT INTO public.eventually_team_members (team_id,user_id,status) VALUES (%s,%s,'approved')",
            (_uuid(result["id"]), _uuid(self.actor.id)),
        )
        return {"id": result["id"]}

    def membership(self, b):
        require(not self.actor.admin, "Team membership is managed by students.", 403)
        team = self.get(b["id"])
        op = b["op"]
        host = str(self.actor.id) == str(team["host_user_id"])
        reviewing = op in {"approve", "reject"}
        require(host if reviewing else (not host or op == "leave"), "Action unavailable for this account.", 403)
        user_id = _uuid(b["user"]) if reviewing else _uuid(self.actor.id)
        team_id = team["team_id"]
        previous = self.one(
            "SELECT status FROM public.eventually_team_members WHERE team_id=%s AND user_id=%s", team_id, user_id,
        )
        if op == "leave":
            require(previous and previous["status"] in {"approved", "pending"}, "You are not in this team.", 409)
            if host:
                successor = self.one(
                    "SELECT user_id FROM public.eventually_team_members "
                    "WHERE team_id=%s AND status='approved' AND user_id<>%s "
                    "ORDER BY joined_at, user_id LIMIT 1",
                    team_id, user_id,
                )
                if successor:
                    self.db.execute(
                        "UPDATE public.eventually_teams SET host_user_id=%s WHERE team_id=%s",
                        (successor["user_id"], team_id),
                    )
                    self.note(successor["user_id"], f"You are now hosting {team['name']}.")
                else:
                    self.db.execute("DELETE FROM public.eventually_teams WHERE team_id=%s", (team_id,))
                    return
            self.db.execute("DELETE FROM public.eventually_team_members WHERE team_id=%s AND user_id=%s", team_id, user_id)
            return
        if reviewing:
            require(previous and previous["status"] == "pending", "There is no pending request.", 409)
        else:
            require(not previous or previous["status"] == "rejected", "Already joined or requested.", 409)
        if op in {"join", "approve"}:
            conflict = self.one(
                "SELECT 1 AS found FROM public.eventually_team_members m "
                "JOIN public.eventually_teams other USING (team_id) "
                "WHERE m.user_id=%s AND m.status='approved' AND other.event_id=%s AND other.team_id<>%s",
                user_id, team["event_id"], team_id,
            )
            require(not conflict, "Leave your current team for this event before joining another one.", 409)
        if op == "reject":
            status = "rejected"
        else:
            count = self.one(
                "SELECT count(*) AS n FROM public.eventually_team_members WHERE team_id=%s AND status='approved'",
                team_id,
            )["n"]
            require(count < team["capacity"], "The team is full.", 409)
            status = "approved" if reviewing or team["join_mode"] == "open" else "pending"
        self.db.execute(
            "INSERT INTO public.eventually_team_members (team_id,user_id,status) VALUES (%s,%s,%s) "
            "ON CONFLICT (team_id,user_id) DO UPDATE SET status=excluded.status,joined_at=now()",
            (team_id, user_id, status),
        )
        if op == "join" and status == "pending":
            body = str(b.get("body", "") or "").strip()
            require(body, "Add a short message to your request.")
            sender = self.one("SELECT display_name FROM public.profiles WHERE user_id=%s", user_id)
            sender_name = sender["display_name"] if sender else "A student"
            self.db.execute(
                "INSERT INTO public.eventually_direct_messages (sender_user_id,recipient_user_id,body) "
                "VALUES (%s,%s,%s)",
                (user_id, team["host_user_id"], f"Request to join {team['name']}: {body}"[:1000]),
            )
            self.note(team["host_user_id"], f"New team request from {sender_name} · {team['name']}")
        else:
            recipient = user_id if reviewing else team["host_user_id"]
            self.note(recipient, f"{team['name']} · membership {status}")

    def team_message(self, b):
        require(not self.actor.admin, "Team chat is available to team members.", 403)
        team = self.get(b["id"])
        user_id = _uuid(self.actor.id)
        member = self.one(
            "SELECT 1 AS found FROM public.eventually_team_members "
            "WHERE team_id=%s AND user_id=%s AND status='approved'",
            team["team_id"], user_id,
        )
        require(member, "Only approved team members can use this chat.", 403)
        body = str(b.get("body", "") or "").strip()
        require(body and len(body) <= 2000, "Enter a message of up to 2,000 characters.")
        message = self.one(
            "INSERT INTO public.eventually_team_messages (team_id,sender_user_id,body) "
            "VALUES (%s,%s,%s) RETURNING message_id::text AS id",
            team["team_id"], user_id, body,
        )
        sender = self.one("SELECT display_name FROM public.profiles WHERE user_id=%s", user_id)
        sender_name = sender["display_name"] if sender else "A team member"
        recipients = self.rows(
            "SELECT user_id FROM public.eventually_team_members "
            "WHERE team_id=%s AND status='approved' AND user_id<>%s",
            team["team_id"], user_id,
        )
        for recipient in recipients:
            self.note(recipient["user_id"], f"New team message from {sender_name} · {team['name']}")
        return {"id": message["id"]}


class SupabaseProfiles(SupabaseService):
    def delete(self, b):
        from psycopg import IntegrityError

        require(self.actor.admin, "Admin access required.", 403)
        target = _uuid(b.get("id"), "Choose a user to delete.")
        actor = _uuid(self.actor.id)
        require(target != actor, "You cannot delete your own account.", 403)

        profiles = {row["user_id"]: row["role"] for row in self.rows(
            "SELECT user_id, role FROM public.profiles WHERE role='admin' OR user_id=%s ORDER BY user_id FOR UPDATE",
            target,
        )}
        require(profiles.get(actor) == "admin", "Admin access required.", 403)
        require(target in profiles, "User unavailable.", 404)

        try:
            for statement in (
                "UPDATE public.events SET owner_user_id=NULL WHERE owner_user_id=%s",
                "UPDATE public.event_history SET actor_user_id=NULL WHERE actor_user_id=%s",
                "DELETE FROM public.user_sessions WHERE user_id=%s",
                "DELETE FROM public.bookmarks WHERE user_id=%s",
                "DELETE FROM public.registrations WHERE user_id=%s",
                "DELETE FROM public.notifications WHERE user_id=%s",
                "DELETE FROM public.eventually_achievements WHERE user_id=%s",
                "DELETE FROM public.profiles WHERE user_id=%s",
            ):
                self.db.execute(statement, (target,))
            deleted = self.one("DELETE FROM auth.users WHERE id=%s RETURNING id", target)
            require(deleted, "User unavailable.", 404)
        except IntegrityError as exc:
            logger.warning("Account deletion was blocked by a database constraint (%s).", exc.diag.constraint_name)
            raise AppError("This account could not be deleted because it still has linked records.", 409) from exc

    def change_photo(self, b):
        require(not b.get("id") or str(b["id"]) == self.actor.id, "Access denied.", 403)
        file_id = self.owned_file(b.get("avatar_url"), "avatar")
        self.db.execute(
            "UPDATE public.profiles SET avatar_file_id=%s WHERE user_id=%s",
            (file_id, _uuid(self.actor.id)),
        )

    def edit(self, b):
        target = str(b.get("id") or self.actor.id)
        require(target == self.actor.id or self.actor.admin, "Access denied.", 403)
        user_id = _uuid(target)
        profile = self.one("SELECT * FROM public.profiles WHERE user_id=%s", user_id)
        require(profile, "Profile unavailable.", 404)
        role = profile["role"]
        if "role" in b:
            require(self.actor.admin and b["role"] in {"student", "admin"}, "Invalid account role.", 403)
            require(target != self.actor.id or b["role"] == role, "You cannot change your own role.", 403)
            if role == "admin" and b["role"] == "student":
                self.rows("SELECT user_id FROM public.profiles WHERE role='admin' ORDER BY user_id FOR UPDATE")
                admins = self.one("SELECT count(*) AS n FROM public.profiles WHERE role='admin'")["n"]
                require(admins > 1, "At least one administrator must remain.", 409)
        name = str(b.get("name", "") or "").strip()
        campus = b.get("university")
        require(name and len(name) <= 90 and campus and
                self.one("SELECT campus_code FROM public.campuses WHERE campus_code=%s", campus),
                "Enter a name and choose a campus.")
        linkedin = str(b.get("linkedin_url", "") or "").strip()
        if linkedin:
            link = urlsplit(linkedin)
            require(link.scheme == "https" and link.hostname in {"linkedin.com", "www.linkedin.com"}
                    and not link.username and not link.password, "Enter a LinkedIn profile URL.")
        avatar = profile["avatar_file_id"]
        if b.get("avatar_url"):
            avatar = self.owned_file(b["avatar_url"], "avatar")
        visible = str(b.get("portfolio_visible", profile["portfolio_visible"])).lower() in {"true", "1", "yes", "on"}
        self.db.execute(
            "UPDATE public.profiles SET display_name=%s,campus_code=%s,linkedin_url=%s,avatar_file_id=%s,"
            "interests=%s,skills=%s,portfolio_notes=%s,portfolio_visible=%s WHERE user_id=%s",
            (name, campus, linkedin, avatar, str(b.get("interests", "") or "")[:400],
             str(b.get("skills", "") or "")[:400], str(b.get("portfolio", "") or "")[:1000],
             visible, user_id),
        )
        if self.actor.admin and role != b.get("role", role):
            role = b["role"]
            self.db.execute("UPDATE public.profiles SET role=%s WHERE user_id=%s", (role, user_id))
            self.note(user_id, f"Your account role was changed to {role}.")

    def theme(self, b):
        require(b.get("theme") in {"light", "dark"}, "Unknown theme.")
        self.db.execute("UPDATE public.profiles SET theme=%s WHERE user_id=%s", (b["theme"], _uuid(self.actor.id)))

    def message(self, b):
        recipient = _uuid(b.get("recipient"))
        body = str(b.get("body", "") or "").strip()
        require(body and recipient != _uuid(self.actor.id), "Choose another account and enter a message.")
        require(self.one("SELECT user_id FROM public.profiles WHERE user_id=%s", recipient), "Recipient unavailable.")
        sender_id = _uuid(self.actor.id)
        self.db.execute(
            "INSERT INTO public.eventually_direct_messages (sender_user_id,recipient_user_id,body) VALUES (%s,%s,%s)",
            (sender_id, recipient, body[:1000]),
        )
        sender = self.one("SELECT display_name FROM public.profiles WHERE user_id=%s", sender_id)
        self.note(recipient, f"New message from {sender['display_name'] if sender else 'a student'}")

    def message_organiser(self, b):
        require(self.actor.role == "student", "Only students can use event messaging.", 403)
        event = self.event(b["id"])
        require(event["status"] in {"Published", "Approved"}, "Event unavailable.", 404)
        registration = self.one(
            "SELECT 1 FROM public.registrations WHERE user_id=%s AND event_id=%s "
            "AND registered_at IS NOT NULL AND status IN ('Registered','Attended')",
            _uuid(self.actor.id), event["event_id"],
        )
        require(registration, "Register for this event to contact the organiser.", 403)
        organiser = self.one(
            "SELECT p.user_id::text AS id,u.email FROM public.profiles p JOIN auth.users u ON u.id=p.user_id "
            "WHERE p.user_id=%s AND p.role='student'", event["owner_user_id"],
        )
        require(organiser and organiser["id"] != self.actor.id, "Student organiser unavailable.", 404)
        self.message({"recipient": organiser["id"], "body": event_message_text(event["title"], b.get("body"))})
        return {"recipient": organiser["id"], "email_notice": (organiser["email"], event["title"])}

    def read(self, _b):
        user_id = _uuid(self.actor.id)
        self.db.execute("UPDATE public.notifications SET read_at=now() WHERE user_id=%s AND read_at IS NULL", (user_id,))
        self.db.execute(
            "UPDATE public.eventually_direct_messages SET read_at=now() WHERE recipient_user_id=%s AND read_at IS NULL",
            (user_id,),
        )


class SupabaseFiles(SupabaseService):
    def store(self, kind, mime, name, body):
        require(0 < len(body) <= Files.limit(kind, mime), "File is empty or too large.")
        row = self.one(
            "INSERT INTO public.eventually_files (owner_user_id,kind,filename,content_type,file_data) "
            "VALUES (%s,%s,%s,%s,%s) RETURNING file_id::text AS id",
            _uuid(self.actor.id), kind, name[:140] or "attachment", mime, body,
        )
        return {"id": row["id"]}

    def get(self, key):
        file_id = _uuid(key, "File unavailable.")
        item = self.one("SELECT * FROM public.eventually_files WHERE file_id=%s", file_id)
        require(item, "File unavailable.", 404)
        owner = str(item["owner_user_id"]) == self.actor.id
        allowed = self.actor.admin or owner
        if not allowed and item["kind"] == "avatar":
            allowed = bool(self.one("SELECT user_id FROM public.profiles WHERE avatar_file_id=%s", file_id))
        if not allowed and item["kind"] == "qr":
            allowed = bool(self.one(
                "SELECT event_id FROM public.events WHERE qr_file_id=%s AND status IN ('Published','Approved') "
                "AND deleted_at IS NULL", file_id,
            ))
        if not allowed and item["kind"] in {"paper", "certificate"}:
            allowed = bool(self.one(
                "SELECT e.event_id FROM public.events e WHERE e.owner_user_id=%s AND e.deleted_at IS NULL "
                "AND (e.proposal_file_id=%s OR EXISTS (SELECT 1 FROM public.eventually_achievements a "
                "WHERE a.event_id=e.event_id AND a.certificate_file_id=%s))",
                _uuid(self.actor.id), file_id, file_id,
            ))
        require(allowed, "Access denied.", 403)
        return {
            "kind": item["kind"], "mime": item["content_type"], "name": item["filename"],
            "body": bytes(item["file_data"]),
        }


SUPABASE_OPERATIONS = {
    "profile": (SupabaseProfiles, "edit"),
    "profile-photo": (SupabaseProfiles, "change_photo"),
    "delete-user": (SupabaseProfiles, "delete"),
    "theme": (SupabaseProfiles, "theme"),
    "message": (SupabaseProfiles, "message"),
    "message-organiser": (SupabaseProfiles, "message_organiser"),
    "read": (SupabaseProfiles, "read"),
    "post": (SupabaseEvents, "post"),
    "decision": (SupabaseEvents, "decision"),
    "delete-event": (SupabaseEvents, "delete"),
    "track": (SupabaseParticipation, "track"),
    "register": (SupabaseParticipation, "register"),
    "untrack": (SupabaseParticipation, "untrack"),
    "validate": (SupabaseParticipation, "validate"),
    "attendance": (SupabaseParticipation, "record"),
    "achievement": (SupabaseParticipation, "record"),
    "host": (SupabaseTeams, "host"),
    "join": (SupabaseTeams, "membership"),
    "team-message": (SupabaseTeams, "team_message"),
    "approve": (SupabaseTeams, "membership"),
    "reject": (SupabaseTeams, "membership"),
    "leave": (SupabaseTeams, "membership"),
}
