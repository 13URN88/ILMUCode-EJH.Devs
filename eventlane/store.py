"""Supabase REST data access for Eventlane.

All application data lives in the project's Supabase PostgreSQL database.
This module is the single place that knows how to talk to it; api.py maps
HTTP requests onto these functions. Requests use the publishable key with
the service-level grants defined in supabase_setup.sql.
"""
from __future__ import annotations

import base64
import hashlib
import logging
import os
import secrets
import time
import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Any

import httpx

from .config import ADMIN_UUID, STUDENT_UUID, SUPABASE_KEY, SUPABASE_URL

MYT = timezone(timedelta(hours=8))
_DB_TIMING = os.environ.get("EVENTLANE_DB_TIMING", "").strip().lower() in {"1", "true", "yes", "on"}
_TIMING_LOGGER = logging.getLogger("uvicorn.error")


class StoreError(Exception):
    """Data access failed or a record was not found."""

    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.status_code = status_code


def _now() -> datetime:
    return datetime.now(MYT)


def _iso(value: datetime) -> str:
    return value.isoformat(timespec="seconds")


class SupabaseStore:
    def __init__(self, url: str | None = None, key: str | None = None):
        self.url = url or SUPABASE_URL
        self.key = key or SUPABASE_KEY
        if not self.url or not self.key:
            raise StoreError(
                "Supabase credentials missing. Put SUPABASE_URL and SUPABASE_KEY in .env.",
                status_code=503,
            )
        self.client = httpx.Client(base_url=self.url, timeout=30.0)
        self._event_form_url_available: bool | None = None

    # -- REST plumbing -----------------------------------------------------

    def _headers(self, prefer: str | None = None) -> dict[str, str]:
        headers = {
            "apikey": self.key,
            "Content-Type": "application/json",
        }
        if self.key.startswith("eyJ"):
            headers["Authorization"] = f"Bearer {self.key}"
        if prefer:
            headers["Prefer"] = prefer
        return headers

    def _request(
        self,
        method: str,
        table: str,
        *,
        query: dict[str, Any] | None = None,
        json: Any = None,
        prefer: str | None = None,
    ) -> Any:
        started = time.perf_counter()
        try:
            response = self.client.request(
                method,
                f"/rest/v1/{table}",
                headers=self._headers(prefer),
                params=query,
                json=json,
            )
        except httpx.HTTPError as error:
            if _DB_TIMING:
                elapsed_ms = (time.perf_counter() - started) * 1000
                _TIMING_LOGGER.info(
                    "supabase method=%s table=%s status=network-error duration_ms=%.1f error=%s",
                    method,
                    table,
                    elapsed_ms,
                    type(error).__name__,
                )
            raise StoreError(f"Could not reach Supabase: {error}", status_code=502) from error
        if _DB_TIMING:
            elapsed_ms = (time.perf_counter() - started) * 1000
            _TIMING_LOGGER.info(
                "supabase method=%s table=%s status=%d duration_ms=%.1f response_bytes=%d",
                method,
                table,
                response.status_code,
                elapsed_ms,
                len(response.content),
            )
        if response.status_code >= 400:
            detail = response.text
            try:
                parsed = response.json()
                detail = parsed.get("message") or detail
            except ValueError:
                pass
            raise StoreError(f"Supabase rejected the request: {detail}", status_code=502)
        if response.status_code == 204 or not response.content:
            return None
        return response.json()

    def _get_one(self, table: str, query: dict[str, Any]) -> dict[str, Any] | None:
        rows = self._request("GET", table, query={**query, "select": "*", "limit": 1})
        return rows[0] if rows else None

    def _must(self, row: dict[str, Any] | None, what: str) -> dict[str, Any]:
        if not row:
            raise StoreError(f"{what} was not found.", status_code=404)
        return row

    # -- Reference data ------------------------------------------------------

    def campuses(self) -> list[dict[str, Any]]:
        return self._request("GET", "campuses", query={"select": "*", "order": "campus_code.asc"})

    def categories(self) -> list[dict[str, Any]]:
        return self._request("GET", "event_categories", query={"select": "*", "order": "category_name.asc"})

    def teammates(self) -> list[dict[str, Any]]:
        return self._request("GET", "teammates", query={"select": "*", "order": "display_name.asc"})

    # -- Events --------------------------------------------------------------

    @staticmethod
    def _event_dict(row: dict[str, Any]) -> dict[str, Any]:
        return {
            "id": row["event_id"],
            "title": row["title"],
            "university": row["campus_code"],
            "category": row["category_name"],
            "date": str(row["event_date"]),
            "deadline": str(row["registration_deadline"]),
            "time": row["event_time"],
            "venue": row["venue"],
            "description": row["description"],
            "association": row["association"],
            "capacity": row["capacity"],
            "occupied": row["occupied"],
            "fee": row["fee"],
            "eligibility": row["eligibility"],
            "contact": row["contact"],
            "status": row["status"],
            "owner": row["owner_user_id"],
            "organiser": row["organiser_name"],
            "formUrl": row.get("form_url") or "",
            "created_at": str(row.get("created_at") or ""),
            "updated_at": str(row.get("updated_at") or ""),
            "paper": "",
            "downloadHref": "",
            "reviewNote": "",
        }

    def events(self, user_id: str | None = None, role: str | None = None) -> list[dict[str, Any]]:
        # Keep the state payload to fields the browser consumes. form_url is
        # optional in existing deployments, so retry without it if absent.
        columns = (
            "event_id,title,description,campus_code,category_name,event_date,"
            "registration_deadline,event_time,venue,association,capacity,occupied,"
            "fee,eligibility,contact,status,owner_user_id,organiser_name"
        )
        include_form_url = self._event_form_url_available is not False
        query: dict[str, Any] = {
            "select": f"{columns},form_url" if include_form_url else columns,
            "order": "event_date.asc",
        }
        if user_id and role != "admin":
            query["or"] = f"(status.eq.Published,owner_user_id.eq.{user_id})"
        try:
            rows = self._request("GET", "events", query=query)
            if include_form_url:
                self._event_form_url_available = True
        except StoreError as error:
            if "form_url" not in str(error).lower():
                raise
            self._event_form_url_available = False
            query["select"] = columns
            rows = self._request("GET", "events", query=query)
        return [self._event_dict(row) for row in rows]

    def event(self, event_id: str, *, include_attachments: bool = True) -> dict[str, Any]:
        row = self._get_one("events", {"event_id": f"eq.{event_id}"})
        result = self._event_dict(self._must(row, "Event"))
        if not include_attachments:
            return result
        attachments = self.event_attachments(event_id)
        if attachments:
            paper = next(
                (
                    item
                    for item in attachments
                    if item["content_type"] in ("application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
                ),
                attachments[-1],
            )
            result["paper"] = paper["filename"]
            result["attachment_id"] = paper["attachment_id"]
            result["downloadHref"] = f"/api/events/{event_id}/attachments/{paper['attachment_id']}/download"
            qr = next((item for item in attachments if (item["content_type"] or "").startswith("image/")), None)
            if qr:
                result["qrHref"] = result["downloadHref"].rsplit("/", 1)[0] + f"/{qr['attachment_id']}/download"
        return result

    def event_history(self, event_id: str) -> list[dict[str, Any]]:
        rows = self._request(
            "GET",
            "event_history",
            query={"select": "*", "event_id": f"eq.{event_id}", "order": "occurred_at.asc"},
        )
        return [
            {
                "action": row["action"],
                "at": str(row["occurred_at"])[:16].replace("T", " "),
                "by": row.get("actor_name") or "",
                "reason": row.get("reason") or "",
            }
            for row in rows
        ]

    def create_event(self, data: dict[str, Any], owner_user_id: str, organiser_name: str) -> dict[str, Any]:
        row = {
            "event_id": str(uuid.uuid4()),
            "title": data["title"],
            "description": data["description"],
            "campus_code": data["campus_code"],
            "category_name": data["category_name"],
            "event_date": data["event_date"],
            "registration_deadline": data["registration_deadline"],
            "event_time": data["event_time"],
            "venue": data["venue"],
            "association": data["association"],
            "capacity": int(data["capacity"]),
            "occupied": 0,
            "fee": float(data["fee"]),
            "eligibility": data["eligibility"],
            "contact": data["contact"],
            "status": "Submitted",
            "owner_user_id": owner_user_id,
            "organiser_name": organiser_name,
        }
        # Optional columns: only send if the events table actually has them,
        # otherwise PostgREST rejects the whole insert with a 400.
        if data.get("form_url"):
            row["form_url"] = data["form_url"]
        try:
            created = self._request("POST", "events", json=row, prefer="return=representation")
        except StoreError:
            # Retry without the optional column in case form_url does not exist.
            row.pop("form_url", None)
            created = self._request("POST", "events", json=row, prefer="return=representation")
        self.add_history(row["event_id"], "Submitted", owner_user_id, organiser_name, "")
        return self._event_dict(created[0] if created else row)

    def update_event(self, event_id: str, changes: dict[str, Any], touch: bool = True) -> None:
        payload = {key: value for key, value in changes.items() if value is not None}
        if touch and payload:
            payload["updated_at"] = _iso(_now())
        if payload:
            self._request("PATCH", "events", query={"event_id": f"eq.{event_id}"}, json=payload)

    def set_event_status(self, event_id: str, status: str, actor_user_id: str, actor_name: str, reason: str = "") -> dict[str, Any]:
        self.update_event(event_id, {"status": status})
        self.add_history(event_id, status, actor_user_id, actor_name, reason)
        return self.event(event_id)

    def add_history(self, event_id: str, action: str, actor_user_id: str | None, actor_name: str, reason: str = "") -> None:
        self._request(
            "POST",
            "event_history",
            json={
                "event_id": event_id,
                "action": action,
                "actor_user_id": actor_user_id,
                "actor_name": actor_name,
                "reason": reason or "",
                "occurred_at": _iso(_now()),
            },
        )

    # -- Sessions ------------------------------------------------------------

    def create_session(self, user_id: str) -> dict[str, Any]:
        token = secrets.token_urlsafe(32)
        token_hash = hashlib.sha256(token.encode()).hexdigest()
        session = {
            "session_id": str(uuid.uuid4()),
            "user_id": user_id,
            "token_hash": token_hash,
            "expires_at": _iso(_now() + timedelta(days=7)),
            "created_at": _iso(_now()),
            "revoked_at": None,
        }
        self._request("POST", "user_sessions", json=session)
        return {"token": token, "session": session}

    def sign_in_with_password(self, email: str, password: str) -> dict[str, Any]:
        """Authenticate against Supabase Auth and return the application session."""
        try:
            response = self.client.post(
                "/auth/v1/token?grant_type=password",
                headers={"apikey": self.key, "Content-Type": "application/json"},
                json={"email": email, "password": password},
                timeout=30.0,
            )
        except httpx.HTTPError as error:
            raise StoreError(f"Could not reach Supabase Auth: {error}", status_code=502) from error
        if response.status_code != 200:
            try:
                code = response.json().get("error_code")
            except ValueError:
                code = None
            if code == "email_not_confirmed":
                raise StoreError("Confirm your account from the email link, then sign in.", status_code=401)
            raise StoreError("Incorrect email or password.", status_code=401)
        auth_user = response.json()
        user_id = auth_user["user"]["id"]
        email = auth_user["user"].get("email", email)

        # Ensure a profile row exists (the signup trigger normally creates one).
        profile = self._get_one("profiles", {"user_id": f"eq.{user_id}"})
        if not profile:
            display_name = (auth_user["user"].get("user_metadata") or {}).get("display_name") or email.split("@")[0]
            self._request(
                "POST",
                "profiles",
                json={
                    "user_id": user_id,
                    "role": "student",
                    "display_name": display_name,
                    "created_at": _iso(_now()),
                    "updated_at": _iso(_now()),
                },
            )
            profile = self._must(self._get_one("profiles", {"user_id": f"eq.{user_id}"}), "Profile")
        return profile

    def sign_up(self, email: str, password: str, display_name: str) -> dict[str, Any]:
        """Create a Supabase Auth account, then its profile row."""
        try:
            response = self.client.post(
                "/auth/v1/signup",
                headers={"apikey": self.key, "Content-Type": "application/json"},
                json={"email": email, "password": password, "data": {"display_name": display_name}},
                timeout=30.0,
            )
        except httpx.HTTPError as error:
            raise StoreError(f"Could not reach Supabase Auth: {error}", status_code=502) from error
        if response.status_code != 200:
            try:
                detail = response.json().get("msg") or response.text
            except ValueError:
                detail = response.text
            raise StoreError(f"Could not create the account: {detail}", status_code=422)
        auth_user = response.json()
        user = auth_user.get("user") or {}
        if not user.get("id") or not auth_user.get("access_token"):
            # Supabase returns a user without a session when email confirmation
            # is enabled. Do not create an application session until the user
            # has completed that verification step.
            raise StoreError(
                "Account created. Check your email for a confirmation link, then sign in.",
                status_code=422,
            )
        user_id = user["id"]
        profile = self._get_one("profiles", {"user_id": f"eq.{user_id}"})
        if not profile:
            self._request(
                "POST",
                "profiles",
                json={
                    "user_id": user_id,
                    "role": "student",
                    "display_name": display_name or email.split("@")[0],
                    "created_at": _iso(_now()),
                    "updated_at": _iso(_now()),
                },
            )
            profile = self._must(self._get_one("profiles", {"user_id": f"eq.{user_id}"}), "Profile")
        return profile

    def resolve_session(self, token: str) -> dict[str, Any] | None:
        if not token:
            return None
        token_hash = hashlib.sha256(token.encode()).hexdigest()
        row = self._get_one("user_sessions", {"token_hash": f"eq.{token_hash}"})
        if not row:
            return None
        if row.get("revoked_at"):
            return None
        try:
            expires = datetime.fromisoformat(str(row["expires_at"]).replace("Z", "+00:00"))
        except ValueError:
            return None
        if expires < datetime.now(timezone.utc):
            return None
        profile = self._get_one("profiles", {"user_id": f"eq.{row['user_id']}"})
        if not profile:
            return None
        return {"user_id": row["user_id"], "role": profile["role"], "display_name": profile["display_name"]}

    def revoke_session(self, token: str) -> None:
        if not token:
            return
        token_hash = hashlib.sha256(token.encode()).hexdigest()
        self._request(
            "PATCH",
            "user_sessions",
            query={"token_hash": f"eq.{token_hash}"},
            json={"revoked_at": _iso(_now())},
        )

    # -- Profiles ------------------------------------------------------------

    def demo_profile(self, role: str) -> dict[str, Any]:
        wanted = ADMIN_UUID if role == "admin" else STUDENT_UUID
        row = self._get_one("profiles", {"user_id": f"eq.{wanted}"})
        if not row:
            row = self._get_one("profiles", {"role": f"eq.{role}", "limit": 1})
        return self._must(row, "Demo profile")

    def profile(self, user_id: str) -> dict[str, Any]:
        row = self._must(self._get_one("profiles", {"user_id": f"eq.{user_id}"}), "Profile")
        return self._profile_dict(row)

    @staticmethod
    def _profile_dict(row: dict[str, Any]) -> dict[str, Any]:
        return {
            "user_id": row["user_id"],
            "name": row["display_name"],
            "role": row["role"],
            "university": row["campus_code"],
            "interests": row["interests"] or "",
            "skills": row["skills"] or "",
            "portfolio": row["portfolio_notes"] or "",
            "visible": bool(row["portfolio_visible"]),
        }

    def update_profile(self, user_id: str, changes: dict[str, Any]) -> dict[str, Any]:
        payload = {
            "display_name": changes["name"],
            "campus_code": changes["university"],
            "interests": changes.get("interests", ""),
            "skills": changes.get("skills", ""),
            "portfolio_notes": changes.get("portfolio", ""),
            "portfolio_visible": bool(changes.get("visible")),
            "updated_at": _iso(_now()),
        }
        self._request("PATCH", "profiles", query={"user_id": f"eq.{user_id}"}, json=payload)
        return self.profile(user_id)

    # -- Registrations and bookmarks ----------------------------------------

    def registrations(self, user_id: str) -> dict[str, Any]:
        rows = self._request("GET", "registrations", query={"select": "*", "user_id": f"eq.{user_id}"})
        return {row["event_id"]: row["status"] for row in rows}

    def bookmarks(self, user_id: str) -> list[str]:
        rows = self._request("GET", "bookmarks", query={"select": "*", "user_id": f"eq.{user_id}"})
        return [row["event_id"] for row in rows]

    def _ensure_conditions(self, event: dict[str, Any], cancel: bool) -> None:
        if cancel:
            return
        if event["status"] != "Published":
            raise StoreError("Registration is closed.")
        if str(event["deadline"]) < _now().date().isoformat():
            raise StoreError("Registration is closed.")

    def register(
        self,
        user_id: str,
        event_id: str,
        cancel: bool,
        event: dict[str, Any] | None = None,
    ) -> str | None:
        if event is None:
            event_row = self._get_one("events", {"event_id": f"eq.{event_id}"})
            event = self._event_dict(self._must(event_row, "Event"))
        existing = self._get_one(
            "registrations",
            {"user_id": f"eq.{user_id}", "event_id": f"eq.{event_id}"},
        )
        if cancel:
            if not existing:
                raise StoreError("You are not registered for this event.")
            self._request(
                "DELETE",
                "registrations",
                query={"user_id": f"eq.{user_id}", "event_id": f"eq.{event_id}"},
            )
            if existing["status"] == "Registered":
                event["occupied"] = max(0, event["occupied"] - 1)
                self.update_event(event_id, {"occupied": event["occupied"]})
            self.notify(user_id, f"Registration cancelled · {event['title']}")
            return None
        if existing:
            raise StoreError("You are already registered for this event.")
        self._ensure_conditions(event, cancel)
        status = "Registered" if event["occupied"] < event["capacity"] else "Waitlisted"
        self._request(
            "POST",
            "registrations",
            json={
                "user_id": user_id,
                "event_id": event_id,
                "status": status,
                "registered_at": _iso(_now()),
                "updated_at": _iso(_now()),
            },
        )
        if status == "Registered":
            event["occupied"] += 1
            self.update_event(event_id, {"occupied": event["occupied"]})
        self.notify(user_id, f"{status} · {event['title']}")
        return status

    def toggle_bookmark(self, user_id: str, event_id: str) -> bool:
        existing = self._get_one(
            "bookmarks",
            {"user_id": f"eq.{user_id}", "event_id": f"eq.{event_id}"},
        )
        if existing:
            self._request(
                "DELETE",
                "bookmarks",
                query={"user_id": f"eq.{user_id}", "event_id": f"eq.{event_id}"},
            )
            return False
        self._request(
            "POST",
            "bookmarks",
            json={"user_id": user_id, "event_id": event_id, "created_at": _iso(_now())},
        )
        return True

    # -- Attachments ----------------------------------------------------------

    def save_attachment(self, event_id: str, filename: str, content_type: str, content: bytes, uploaded_by: str, key: str | None = None) -> str:
        # The schema allows one attachment row per event, so replace any
        # existing one instead of inserting a duplicate.
        self._request("DELETE", "proposal_attachments", query={"event_id": f"eq.{event_id}"})
        attachment_id = key or str(uuid.uuid4())
        self._request(
            "POST",
            "proposal_attachments",
            json={
                "attachment_id": attachment_id,
                "event_id": event_id,
                "filename": filename,
                "content_type": content_type,
                "file_data": base64.b64encode(content).decode(),
                "uploaded_by": uploaded_by,
                "uploaded_at": _iso(_now()),
            },
        )
        return attachment_id

    def attachment(self, attachment_id: str) -> dict[str, Any]:
        row = self._must(self._get_one("proposal_attachments", {"attachment_id": f"eq.{attachment_id}"}), "Attachment")
        return {
            "filename": row["filename"],
            "content_type": row["content_type"] or "application/octet-stream",
            "content": base64.b64decode(row["file_data"]),
        }

    def event_attachments(self, event_id: str) -> list[dict[str, Any]]:
        return self._request(
            "GET",
            "proposal_attachments",
            query={
                "select": "attachment_id,filename,content_type",
                "event_id": f"eq.{event_id}",
                "order": "uploaded_at.asc",
            },
        )

    # -- Notifications ---------------------------------------------------------

    def notify(self, user_id: str, message: str) -> None:
        self._request(
            "POST",
            "notifications",
            json={"user_id": user_id, "message": message, "created_at": _iso(_now()), "read_at": None},
        )

    def notifications(self, user_id: str, *, mark_read: bool = False) -> list[dict[str, Any]]:
        rows = self._request(
            "GET",
            "notifications",
            query={"select": "*", "user_id": f"eq.{user_id}", "order": "created_at.desc", "limit": 50},
        )
        unread_ids = [row["notification_id"] for row in rows if not row.get("read_at")]
        if mark_read and unread_ids:
            self._request(
                "PATCH",
                "notifications",
                query={
                    "user_id": f"eq.{user_id}",
                    "notification_id": f"in.({','.join(unread_ids)})",
                    "read_at": "is.null",
                },
                json={"read_at": _iso(_now())},
            )
        return [
            {"message": row["message"], "at": str(row["created_at"])[:16].replace("T", " ")}
            for row in rows
        ]

    # -- Roadmaps ---------------------------------------------------------------

    def roadmap(self, user_id: str) -> dict[str, Any] | None:
        row = self._get_one("roadmaps", {"user_id": f"eq.{user_id}"})
        if not row:
            return None
        steps = self._request(
            "GET",
            "roadmap_steps",
            query={"select": "*", "roadmap_id": f"eq.{row['roadmap_id']}", "order": "step_order.asc"},
        )
        return {
            "goal": row["goal"],
            "steps": [
                {"title": step["title"], "done": bool(step["is_done"])}
                for step in steps
            ],
        }

    def save_roadmap(self, user_id: str, goal: str, steps: list[dict[str, Any]] | None = None) -> dict[str, Any]:
        existing = self._get_one("roadmaps", {"user_id": f"eq.{user_id}"})
        now = _iso(_now())
        if existing and existing["goal"] == goal:
            return self.roadmap(user_id)
        if existing:
            self._request("DELETE", "roadmap_steps", query={"roadmap_id": f"eq.{existing['roadmap_id']}"})
            self._request("PATCH", "roadmaps", query={"roadmap_id": f"eq.{existing['roadmap_id']}"}, json={"goal": goal, "updated_at": now})
            roadmap_id = existing["roadmap_id"]
        else:
            roadmap_id = str(uuid.uuid4())
            self._request(
                "POST",
                "roadmaps",
                json={"roadmap_id": roadmap_id, "user_id": user_id, "goal": goal, "created_at": now, "updated_at": now},
            )
        default_steps = steps or [
            {"title": "Identify an event that supports your goal", "done": False},
            {"title": "Register or connect with a teammate", "done": False},
            {"title": "Attend and record what you learned", "done": False},
        ]
        for order, step in enumerate(default_steps, start=1):
            self._request(
                "POST",
                "roadmap_steps",
                json={
                    "step_id": str(uuid.uuid4()),
                    "roadmap_id": roadmap_id,
                    "step_order": order,
                    "title": step["title"],
                    "is_done": bool(step["done"]),
                    "completed_at": _iso(_now()) if step["done"] else None,
                },
            )
        return self.roadmap(user_id)

    def delete_roadmap(self, user_id: str) -> None:
        row = self._get_one("roadmaps", {"user_id": f"eq.{user_id}"})
        if not row:
            return
        self._request("DELETE", "roadmap_steps", query={"roadmap_id": f"eq.{row['roadmap_id']}"})
        self._request("DELETE", "roadmaps", query={"roadmap_id": f"eq.{row['roadmap_id']}"})

    def toggle_roadmap_step(self, user_id: str, index: int, done: bool) -> dict[str, Any] | None:
        row = self._get_one("roadmaps", {"user_id": f"eq.{user_id}"})
        if not row:
            return None
        steps = self._request(
            "GET",
            "roadmap_steps",
            query={"select": "*", "roadmap_id": f"eq.{row['roadmap_id']}", "order": "step_order.asc"},
        )
        if index < 0 or index >= len(steps):
            raise StoreError("Roadmap step was not found.", status_code=404)
        self._request(
            "PATCH",
            "roadmap_steps",
            query={"step_id": f"eq.{steps[index]['step_id']}"},
            json={"is_done": done, "completed_at": _iso(_now()) if done else None},
        )
        return self.roadmap(user_id)

    # -- Teammate invitations -----------------------------------------------------

    def invitations(self, user_id: str) -> dict[str, Any]:
        rows = self._request(
            "GET",
            "teammate_invitations",
            query={"select": "*", "sender_user_id": f"eq.{user_id}", "order": "created_at.desc"},
        )
        return {row["teammate_id"]: row["status"] for row in rows}

    def toggle_invitation(self, user_id: str, teammate_id: str) -> dict[str, Any]:
        existing = self._get_one(
            "teammate_invitations",
            {"sender_user_id": f"eq.{user_id}", "teammate_id": f"eq.{teammate_id}"},
        )
        now = _iso(_now())
        if existing:
            self._request(
                "DELETE",
                "teammate_invitations",
                query={"invitation_id": f"eq.{existing['invitation_id']}"},
            )
            return {"status": "withdrawn", "invites": self.invitations(user_id)}
        teammate = self._must(self._get_one("teammates", {"teammate_id": f"eq.{teammate_id}"}), "Teammate")
        self._request(
            "POST",
            "teammate_invitations",
            json={
                "invitation_id": str(uuid.uuid4()),
                "sender_user_id": user_id,
                "teammate_id": teammate_id,
                "status": "Pending",
                "created_at": now,
                "updated_at": now,
            },
        )
        self.notify(user_id, f"Invitation sent · {teammate['display_name']}")
        return {"status": "sent", "invites": self.invitations(user_id)}

    def close(self) -> None:
        self.client.close()
