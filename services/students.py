from fastapi import HTTPException, Request
from store import EventStore, CATALOGUE, now
from .sessions import SessionService
from .validation import CAMPUSES, check, text_field


class StudentService:
    def __init__(self, store: EventStore, sessions: SessionService):
        self.store = store
        self.sessions = sessions

    def student_action(self, action: str, payload: dict, request: Request):
        with self.store.transaction(True) as db:
            self.sessions.require(db, request, "student")
            data = self.store.personal(db)
            eid = str(payload.get("id", ""))
            if action in ("registration", "bookmark"):
                e = self.store.event(db, eid)
                check(e and e["status"] == "Published", 404, "Event unavailable.")
            if action == "registration":
                check(e["deadline"] >= now()[:10], 409, "Registration closed.")
                if eid in data["registrations"]:
                    del data["registrations"][eid]
                    label = "Registration cancelled"
                else:
                    label = (
                        "Registered" if e["occupied"] < e["capacity"] else "Waitlisted"
                    )
                    data["registrations"][eid] = label
                data["notes"].insert(
                    0, dict(message=label + " · " + e["title"], at=now())
                )
            elif action in ("bookmark", "invite"):
                key = "saved" if action == "bookmark" else "invites"
                if action == "invite":
                    check(
                        any(p["id"] == eid for p in CATALOGUE["teammates"]),
                        404,
                        "Unknown teammate.",
                    )
                if eid in data[key]:
                    data[key].remove(eid)
                else:
                    data[key].append(eid)
            elif action == "profile":
                check(payload.get("university") in CAMPUSES, 422, "Unknown university.")
                data["profile"] = {
                    k: str(payload.get(k, ""))[:1000]
                    for k in ("name", "university", "interests", "skills", "portfolio")
                }
                data["profile"]["name"] = text_field(payload, "name", 80)
                data["profile"]["visible"] = bool(payload.get("visible"))
            elif action == "roadmap":
                goal = text_field(payload, "goal", 160)
                if not data["roadmap"] or data["roadmap"]["goal"] != goal:
                    steps = [
                        "Identify an event that supports your goal",
                        "Register or connect with a teammate",
                        "Attend and record what you learned",
                    ]
                    data["roadmap"] = dict(
                        goal=goal, steps=[dict(title=s, done=False) for s in steps]
                    )
            elif action == "delete-roadmap":
                data["roadmap"] = None
            elif action == "milestone":
                index = payload.get("index")
                check(
                    data["roadmap"]
                    and type(index) is int
                    and 0 <= index < len(data["roadmap"]["steps"]),
                    422,
                    "Invalid milestone.",
                )
                data["roadmap"]["steps"][index]["done"] = payload.get("done") is True
            else:
                raise HTTPException(404, "Unknown action.")
            self.store.save_personal(db, data)
        return {"ok": True}
