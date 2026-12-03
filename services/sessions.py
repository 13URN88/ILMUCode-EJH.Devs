import secrets
import time
from fastapi import Request, Response
from store import EventStore
from .validation import check


class SessionService:
    def __init__(self, store: EventStore):
        self.store = store

    def role_of(self, db, request):
        row = db.execute(
            "SELECT role FROM sessions WHERE token=? AND expires>?",
            (request.cookies.get("eventlane"), time.time()),
        ).fetchone()
        return row[0] if row else ""

    def require(self, db, request, role):
        check(
            self.role_of(db, request) == role,
            403,
            "This action requires the " + role + " account.",
        )

    def session(self, role: str, request: Request, response: Response):
        check(role in ("student", "admin", "logout"), 400, "Unknown demo account.")
        with self.store.transaction(True) as db:
            db.execute(
                "DELETE FROM sessions WHERE token=? OR expires<=?",
                (request.cookies.get("eventlane"), time.time()),
            )
            if role == "logout":
                response.delete_cookie("eventlane")
            else:
                token = secrets.token_urlsafe(32)
                db.execute(
                    "INSERT INTO sessions VALUES (?,?,?)",
                    (token, role, int(time.time()) + 28800),
                )
                response.set_cookie(
                    "eventlane", token, httponly=True, samesite="strict", max_age=28800
                )
        return {"ok": True}
