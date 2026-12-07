"""Supabase-backed application read model and actions."""
from __future__ import annotations

import re
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, time, timedelta, timezone
from urllib.parse import urlsplit

from .core import AppError, require
from .supabase import Supabase

MYT = timedelta(hours=8)


def _date_time(day, clock):
    return datetime.fromisoformat(f"{day}T{clock}").replace(tzinfo=timezone(MYT)).isoformat()


def _one(rows):
    return rows[0] if rows else None


def _in(values):
    safe = []
    for value in values:
        value = str(value)
        if re.fullmatch(r"[A-Za-z0-9_-]+", value):
            safe.append(value)
        else:
            safe.append('"' + value.replace('\\', '\\\\').replace('"', '\\"') + '"')
    return "in.(" + ",".join(safe) + ")"


def _profile(row):
    if not row:
        return None
    return {
        "id": row.get("user_id"),
        "name": row.get("display_name") or "Student",
        "university": row.get("campus_code") or "",
        "skills": row.get("skills") or "",
        "interests": row.get("interests") or "",
        "portfolio": row.get("portfolio_notes") or "",
        "portfolio_visible": bool(row.get("portfolio_visible", False)),
        "avatar_url": row.get("avatar_path") or "",
        "linkedin_url": row.get("linkedin_url") or "",
        "updated_at": row.get("updated_at"),
        "role": row.get("role", "student"),
        "theme": row.get("theme", "light"),
    }


class SupabaseApplication:
    def __init__(self, db: Supabase, user):
        self.db = db
        self.user = user
        self.uid = user["id"]

    def _events(self):
        rows = self.db.select("events", order="event_date.asc,event_time.asc")
        return rows or []

    def snapshot(self):
        jobs = {
            "me": lambda: self.db.select("profiles", user_id="eq." + self.uid),
            "visible_profiles": lambda: self.db.select("visible_profiles"),
            "team_profiles": lambda: self.db.select("team_visible_profiles"),
            "campuses": lambda: self.db.select("campuses", order="name.asc"),
            "categories": lambda: self.db.select("event_categories", order="category_name.asc"),
            "events": self._events,
            "teams": lambda: self.db.select("event_teams", order="created_at.desc", limit="500"),
            "bookmarks": lambda: self.db.select("bookmarks", user_id="eq." + self.uid),
            "registrations": lambda: self.db.select("registrations", user_id="eq." + self.uid),
            "attendance": lambda: self.db.select("event_attendance", order="updated_at.desc", limit="1000"),
            "achievements": lambda: self.db.select("event_achievements", order="created_at.desc", limit="1000"),
            "requests": lambda: self.db.select("team_join_requests", order="created_at.desc", limit="500"),
            "notifications": lambda: self.db.select("notifications", user_id="eq." + self.uid,
                                                       order="created_at.desc", limit="200"),
        }
        with ThreadPoolExecutor(max_workers=11) as pool:
            futures = {name: pool.submit(call) for name, call in jobs.items()}
            result = {name: future.result() for name, future in futures.items()}

        raw_me = _one(result["me"])
        if not raw_me:
            metadata = self.user.get("user_metadata") or {}
            created = self.db.insert("profiles", {
                "user_id": self.uid,
                "display_name": metadata.get("display_name", ""),
                "role": "student",
            })
            raw_me = _one(created) or {"user_id": self.uid, "role": "student"}
        me = _profile(raw_me)
        if self.user.get("email") and not raw_me.get("display_name"):
            me["name"] = self.user["email"].split("@", 1)[0]

        events = [self._event(row) for row in result["events"]]
        event_ids = [item["id"] for item in events]
        event_history, attachments = [], []
        if event_ids:
            q = _in(event_ids)
            event_history = self.db.select("event_history", event_id=q, order="occurred_at.asc")
            attachments = self.db.select("proposal_attachments",
                                         select="event_id,filename,content_type,storage_path,uploaded_at",
                                         event_id=q)
        history_by_event = {}
        for row in event_history:
            history_by_event.setdefault(row["event_id"], []).append({
                "action": row["action"], "at": row["occurred_at"],
                "by": row.get("actor_name", ""), "reason": row.get("reason", ""),
            })
        attachment_by_event = {row["event_id"]: row for row in attachments}
        for event in events:
            event["history"] = history_by_event.get(event["id"], [])
            attachment = attachment_by_event.get(event["id"])
            if attachment:
                event["paper"] = attachment.get("filename", "")
                event["fileKey"] = attachment.get("storage_path", "")

        campus_rows = result["campuses"]
        campuses = [[r["campus_code"], r["name"], r["state"], float(r["longitude"]), float(r["latitude"])]
                    for r in campus_rows]
        categories = [r["category_name"] for r in result["categories"]]

        teams_raw = result["teams"]
        teams = [{
            "id": row["team_id"], "team_id": row["team_id"], "event_id": row["event_id"],
            "host_id": row["host_user_id"], "name": row["name"], "capacity": row["capacity"],
            "join_mode": row["join_mode"], "skills": row["skills"], "about": row["about"],
        } for row in teams_raw]
        team_ids = [row["team_id"] for row in teams_raw]
        members = self.db.select("event_team_members", team_id=_in(team_ids), order="joined_at.asc") if team_ids else []
        team_members = [{
            "team_id": row["team_id"], "user_id": row["user_id"], "status": row["status"],
            "joined_at": row.get("joined_at"),
        } for row in members]
        team_messages = self.db.select("team_messages", team_id=_in(team_ids),
                                       order="created_at.desc,message_id.desc", limit="200") if team_ids else []
        team_messages.reverse()
        team_messages = [{
            "id": row["message_id"], "message_id": row["message_id"], "team_id": row["team_id"],
            "sender_id": row["sender_user_id"], "sender_user_id": row["sender_user_id"],
            "body": row["body"], "created_at": row["created_at"],
        } for row in team_messages]
        requests = [{
            "id": row["request_id"], "request_id": row["request_id"], "team_id": row["team_id"],
            "event_id": row["event_id"], "user_id": row["requester_user_id"],
            "requester_user_id": row["requester_user_id"], "host_user_id": row["host_user_id"],
            "message": row["message"], "status": row["status"], "created_at": row["created_at"],
        } for row in result["requests"]]

        bookmark_events = {row["event_id"] for row in result["bookmarks"]}
        registration_by_event = {row["event_id"]: row["status"] for row in result["registrations"]}
        participation = {}
        for event_id in bookmark_events | set(registration_by_event):
            key = (self.uid, event_id)
            participation[key] = {
                "id": event_id, "user_id": self.uid, "event_id": event_id,
                "attendance_status": "", "result": "", "certificate": "",
                "verification_status": "", "verified_by": None, "verified_at": None, "reason": "",
                "registration_status": registration_by_event.get(event_id, ""),
            }
        for row in result["attendance"]:
            key = (row["user_id"], row["event_id"])
            participation.setdefault(key, {
                "id": row["event_id"], "user_id": row["user_id"], "event_id": row["event_id"],
                "attendance_status": "", "result": "", "certificate": "",
                "verification_status": "", "verified_by": None, "verified_at": None, "reason": "",
                "registration_status": "",
            })["attendance_status"] = row["status"]
        for row in result["achievements"]:
            key = (row["user_id"], row["event_id"])
            participation.setdefault(key, {
                "id": row["achievement_id"], "user_id": row["user_id"], "event_id": row["event_id"],
                "attendance_status": "", "result": "", "certificate": "",
                "verification_status": "", "verified_by": None, "verified_at": None, "reason": "",
                "registration_status": "",
            }).update({
                "id": row["achievement_id"], "result": row["result"],
                "certificate": row["certificate_path"], "verification_status": row["verification_status"],
                "verified_by": row.get("verified_by"), "verified_at": row.get("verified_at"),
                "reason": row.get("reason", ""),
            })

        profile_rows = {row["user_id"]: row for row in result["visible_profiles"]}
        profile_rows.update({row["user_id"]: row for row in result["team_profiles"]})
        profile_rows[self.uid] = raw_me
        if me.get("role") == "admin":
            profile_rows.update({row["user_id"]: row for row in self.db.select("profiles")})
        profiles = [_profile(row) for row in profile_rows.values()]
        profiles = [row for row in profiles if row]

        # Only return proposals the database policy allowed this user to read.
        event_by_id = {row["id"]: row for row in events}
        requests_by_id = {row["id"]: row for row in requests}
        notes = [{
            "id": row["notification_id"], "message": row["message"],
            "created_at": row["created_at"], "is_read": bool(row.get("read_at")),
        } for row in result["notifications"]]
        unread = sum(not row["is_read"] for row in notes)
        registrations = {event_id: True for event_id in bookmark_events}
        registrations.update({event_id: True for event_id in registration_by_event})
        return {
            "me": me,
            "events": events,
            "profiles": profiles,
            "campuses": campuses,
            "categories": categories,
            "teams": teams,
            "members": team_members,
            "teamRequests": list(requests_by_id.values()),
            "teamMessages": team_messages,
            "participation": list(participation.values()),
            "registrations": registrations,
            "bookmarks": {event_id: True for event_id in bookmark_events},
            "notes": notes,
            "unread": unread,
        }

    @staticmethod
    def _event(row):
        start = _date_time(row["event_date"], row["event_time"])
        end = _date_time(row["event_end_date"], row["event_end_time"])
        return {
            "id": row["event_id"], "owner": row.get("owner_user_id"),
            "title": row["title"], "description": row.get("description", ""),
            "university": row["campus_code"], "category": row["category_name"],
            "date": row["event_date"], "deadline": row["registration_deadline"],
            "time": row["event_time"][:5], "starts": start, "ends": end,
            "venue": row["venue"], "association": row["association"],
            "capacity": row["capacity"], "occupied": row["occupied"],
            "fee": float(row["fee"] or 0), "eligibility": row.get("eligibility", ""),
            "contact": row.get("contact", ""), "status": row["status"],
            "formUrl": row.get("registration_url", ""), "qrKey": row.get("qr_path", ""),
            "created_at": row.get("created_at"), "updated_at": row.get("updated_at"),
        }

    def action(self, payload):
        op = payload.get("op")
        if op == "profile":
            target = payload.get("id") or self.uid
            require(target == self.uid, "You can only edit your own profile.", 403)
            name = str(payload.get("name", "")).strip()
            campus = str(payload.get("university", ""))
            require(name and campus, "Enter a name and choose a university.")
            linkedin = str(payload.get("linkedin_url", "")).strip()
            if linkedin:
                link = urlsplit(linkedin)
                require(link.scheme == "https" and link.hostname in {"linkedin.com", "www.linkedin.com"}
                        and not link.username and not link.password, "Enter a LinkedIn profile URL.")
            visible = payload.get("portfolio_visible") in {True, "true", "on", "1", 1}
            current = _one(self.db.select("profiles", user_id="eq." + self.uid)) or {}
            avatar_path = payload.get("avatar_url") or current.get("avatar_path", "")
            self.db.update("profiles", {"user_id": "eq." + self.uid}, {
                "display_name": name[:90], "campus_code": campus,
                "linkedin_url": linkedin, "avatar_path": avatar_path,
                "interests": str(payload.get("interests", ""))[:400],
                "skills": str(payload.get("skills", ""))[:400],
                "portfolio_notes": str(payload.get("portfolio", ""))[:1000],
                "portfolio_visible": visible,
            })
            return {"ok": True}
        if op == "admin-profile":
            role = str(payload.get("role", "student"))
            require(role in {"student", "admin"}, "Choose a valid user role.")
            name = str(payload.get("name", "")).strip()
            require(name, "Enter a display name.")
            campus = str(payload.get("university", ""))
            theme = str(payload.get("theme", "light"))
            require(theme in {"dark", "light"}, "Choose a valid theme.")
            self.db.rpc("admin_update_profile", {
                "p_user_id": str(payload.get("id", "")),
                "p_display_name": name[:90],
                "p_campus_code": campus or None,
                "p_role": role,
                "p_theme": theme,
                "p_skills": str(payload.get("skills", ""))[:400],
                "p_interests": str(payload.get("interests", ""))[:400],
                "p_portfolio_notes": str(payload.get("portfolio", ""))[:1000],
                "p_portfolio_visible": payload.get("portfolio_visible") in {True, "true", "on", "1", 1},
            })
            return {"ok": True}
        if op == "theme":
            require(payload.get("theme") in {"light", "dark"}, "Unknown theme.")
            self.db.update("profiles", {"user_id": "eq." + self.uid}, {"theme": payload["theme"]})
            return {"ok": True}
        if op == "read":
            self.db.rpc("mark_notifications_read")
            return {"ok": True}
        if op == "post":
            return self._post_event(payload)
        if op == "decision":
            self.db.rpc("review_event_proposal", {
                "p_event_id": str(payload.get("id", "")), "p_status": payload.get("status"),
                "p_reason": str(payload.get("reason", ""))[:400],
            })
            return {"ok": True}
        if op == "delete-event":
            self.db.rpc("delete_event_proposal", {"p_event_id": str(payload.get("id", ""))})
            return {"ok": True}
        if op == "track":
            self.db.insert("bookmarks", {"user_id": self.uid, "event_id": str(payload.get("id", ""))},
                           ignore_duplicates=True)
            return {"ok": True}
        if op == "untrack":
            self.db.delete("bookmarks", {"user_id": "eq." + self.uid,
                                          "event_id": "eq." + str(payload.get("id", ""))})
            return {"ok": True}
        if op == "host":
            team_id = self.db.rpc("host_event_team", {
                "p_event_id": str(payload.get("event", "")), "p_name": str(payload.get("name", "")),
                "p_capacity": int(payload.get("capacity", 0)), "p_join_mode": payload.get("mode"),
                "p_skills": str(payload.get("skills", ""))[:400],
                "p_about": str(payload.get("about", ""))[:1000],
            })
            return {"id": team_id}
        if op == "join":
            self.db.rpc("join_event_team", {"p_team_id": str(payload.get("id", ""))})
            return {"ok": True}
        if op == "request-team":
            request_id = self.db.rpc("request_event_team_join", {
                "p_team_id": str(payload.get("id", "")), "p_message": str(payload.get("body", ""))[:1000],
            })
            return {"id": request_id}
        if op in {"approve", "reject"}:
            self.db.rpc("review_event_team_request", {
                "p_team_id": str(payload.get("id", "")), "p_user_id": str(payload.get("user", "")),
                "p_decision": "approve" if op == "approve" else "decline",
            })
            return {"ok": True}
        if op == "leave":
            self.db.rpc("leave_event_team", {"p_team_id": str(payload.get("id", ""))})
            return {"ok": True}
        if op == "team-message":
            self.db.rpc("send_team_message", {
                "p_team_id": str(payload.get("id", "")), "p_body": str(payload.get("body", ""))[:2000],
            })
            return {"ok": True}
        if op == "attendance":
            self.db.rpc("record_event_attendance", {
                "p_event_id": str(payload.get("id", "")), "p_status": payload.get("status"),
            })
            return {"ok": True}
        if op == "achievement":
            self.db.rpc("submit_event_achievement", {
                "p_event_id": str(payload.get("id", "")),
                "p_result": str(payload.get("result", ""))[:200],
                "p_certificate_path": str(payload.get("certificate", "")),
            })
            return {"ok": True}
        if op == "validate":
            self.db.rpc("review_event_achievement", {
                "p_achievement_id": str(payload.get("id", "")), "p_status": payload.get("status"),
                "p_reason": str(payload.get("reason", ""))[:400],
            })
            return {"ok": True}
        raise AppError("This action is not available.", 400)

    def _post_event(self, payload):
        start_day = str(payload.get("date", ""))
        end_value = str(payload.get("end", ""))
        try:
            end_date, end_time = end_value.split("T", 1)
            date.fromisoformat(start_day)
            deadline_day = date.fromisoformat(str(payload.get("deadline", "")))
            date.fromisoformat(end_date)
            time.fromisoformat(str(payload.get("time", "")))
            time.fromisoformat(end_time)
            capacity, fee = int(payload.get("capacity", 0)), float(payload.get("fee", 0))
        except (ValueError, TypeError):
            raise AppError("Check the event dates, times, capacity, and fee.")
        campus = str(payload.get("university", ""))
        category = str(payload.get("category", ""))
        require(campus and category, "Choose a university and category.")
        for field in ("title", "venue", "description", "association"):
            require(str(payload.get(field, "")).strip(), "Check the event details.")
        require(1 <= capacity <= 5000 and 0 <= fee <= 5000, "Invalid capacity or fee.")
        require(deadline_day <= date.fromisoformat(start_day),
                "Registration deadline must be on or before the event date.")
        url = str(payload.get("formUrl", "")).strip()
        if url:
            parsed = urlsplit(url)
            require(parsed.scheme == "https" and parsed.hostname and not parsed.username and not parsed.password,
                    "Enter an HTTPS registration URL.")
        old_id = str(payload.get("id", ""))
        old = _one(self.db.select("events", event_id="eq." + old_id)) if old_id else None
        if old_id:
            require(old is not None, "This event is unavailable.", 404)
        event = {
            "title": str(payload.get("title", "")).strip()[:160],
            "description": str(payload.get("description", ""))[:4000],
            "campus_code": campus, "category_name": category, "event_date": start_day,
            "registration_deadline": str(payload.get("deadline", "")),
            "event_time": str(payload.get("time", "")), "event_end_date": end_date,
            "event_end_time": end_time, "venue": str(payload.get("venue", ""))[:300],
            "association": str(payload.get("association", ""))[:200], "capacity": capacity,
            "fee": fee, "eligibility": str(payload.get("eligibility", ""))[:500],
            "contact": str(payload.get("contact", ""))[:200], "registration_url": url,
            "organiser_name": (self.user.get("user_metadata") or {}).get("display_name", ""),
        }
        result = self.db.rpc("submit_event", {
            "p_event_id": old_id or None, "p_event": event,
            "p_paper_path": str(payload.get("fileKey", "")),
            "p_paper_name": str(payload.get("paper", ""))[:255],
            "p_paper_type": str(payload.get("paperType", "")),
            "p_qr_path": str(payload.get("qrKey", "")),
        })
        return {"id": result}

    def upload(self, kind, mime, filename, content):
        formats = {
            "avatar": {"image/png", "image/jpeg"},
            "qr": {"image/png", "image/jpeg"},
            "certificate": {"image/png", "image/jpeg", "application/pdf"},
            "paper": {"application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"},
        }
        require(mime in formats.get(kind, set()), "Unsupported file type.")
        limit = 2 if kind in {"avatar", "qr"} else 5
        require(0 < len(content) <= limit * 1024 * 1024, "File is empty or too large.")
        suffix = filename.rsplit(".", 1)[-1].lower() if "." in filename else "bin"
        require(re.fullmatch(r"[a-z0-9]{1,8}", suffix) is not None, "Invalid file name.")
        import uuid
        path = f"{self.uid}/{kind}/{uuid.uuid4().hex}.{suffix}"
        self.db.storage_upload(path, mime, content)
        return {"id": path}

    def download(self, path):
        require(path and ".." not in path.split("/"), "File unavailable.", 404)
        response = self.db.storage_download(path)
        mime = response.headers.get("content-type", "application/octet-stream")
        filename = path.rsplit("/", 1)[-1]
        return mime, filename, response.content
