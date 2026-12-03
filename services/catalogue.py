import json
from fastapi import Request
from store import EventStore, STUDENT, personal_defaults
from .sessions import SessionService


class CatalogueService:
    def __init__(self, store: EventStore, sessions: SessionService):
        self.store = store
        self.sessions = sessions

    def state(self, request: Request):
        with self.store.transaction() as db:
            role = self.sessions.role_of(db, request)
            data = self.store.personal(db) if role == "student" else personal_defaults()
            if role != "student":
                data["registrations"] = {}
            events = []
            for row in db.execute("SELECT document FROM events"):
                e = json.loads(row[0])
                privileged = role == "admin" or (
                    role == "student" and e.get("owner") == STUDENT
                )
                if e["status"] != "Published" and not privileged:
                    continue
                if not privileged:
                    for key in (
                        "history",
                        "reviewNote",
                        "paper",
                        "fileKey",
                        "owner",
                        "organiser",
                    ):
                        e.pop(key, None)
                events.append(e)
        return {**data, "events": events, "role": role}
