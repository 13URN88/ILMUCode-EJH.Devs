import json
import math
import secrets
from datetime import date, time as clock
from pathlib import PurePosixPath
from urllib.parse import quote
from fastapi import HTTPException, Request, Response
from starlette.datastructures import UploadFile
from store import EventStore, CATALOGUE, STUDENT, now
from .sessions import SessionService
from .validation import CAMPUSES, check, text_field

LIMIT = 5 * 1024 * 1024


class ProposalService:
    def __init__(self, store: EventStore, sessions: SessionService):
        self.store = store
        self.sessions = sessions

    async def submit(self, request: Request):
        with self.store.transaction() as db:
            self.sessions.require(db, request, "student")
        async with request.form(max_files=1, max_fields=20) as form:
            e = {
                k: text_field(form, k, 1200 if k == "description" else 160)
                for k in (
                    "title",
                    "description",
                    "university",
                    "category",
                    "association",
                    "venue",
                    "contact",
                    "eligibility",
                    "date",
                    "deadline",
                    "time",
                )
            }
            check(
                e["university"] in CAMPUSES
                and e["category"] in CATALOGUE["categories"],
                422,
                "Unknown campus or category.",
            )
            try:
                deadline, start = date.fromisoformat(e["deadline"]), date.fromisoformat(
                    e["date"]
                )
                clock.fromisoformat(e["time"])
                e.update(capacity=int(form["capacity"]), fee=float(form["fee"]))
            except (KeyError, ValueError, TypeError):
                raise HTTPException(422, "Invalid date, time, fee or capacity.")
            check(
                now()[:10] <= deadline.isoformat() <= start.isoformat()
                and 1 <= e["capacity"] <= 5000
                and math.isfinite(e["fee"])
                and 0 <= e["fee"] <= 5000,
                422,
                "Check dates, capacity and fee.",
            )
            upload = form.get("paper")
            blob = None
            if isinstance(upload, UploadFile) and upload.filename:
                filename = PurePosixPath(upload.filename.replace(chr(92), "/")).name
                check(
                    filename.lower().endswith((".pdf", ".docx"))
                    and len(filename) <= 255,
                    422,
                    "Choose a PDF or DOCX.",
                )
                blob = await upload.read(LIMIT + 1)
                check(
                    0 < len(blob) <= LIMIT, 422, "Choose a non-empty file up to 5 MB."
                )
            edit_id = form.get("id")
        with self.store.transaction(True) as db:
            self.sessions.require(db, request, "student")
            old = self.store.event(db, edit_id) if edit_id else {}
            if edit_id:
                check(
                    old
                    and old.get("owner") == STUDENT
                    and old["status"] == "Needs amendments",
                    403,
                    "Proposal cannot be amended.",
                )
            check(blob is not None or old.get("paper"), 422, "Attach the kertas kerja.")
            member = self.store.personal(db)
            name = member["profile"]["name"]
            e.update(
                id=edit_id or secrets.token_hex(16),
                owner=STUDENT,
                organiser=name,
                occupied=0,
                status="Submitted",
                fileKey=True,
                paper=filename if blob else old["paper"],
                history=old.get("history", [])
                + [dict(action="Submitted", at=now(), by=name)],
            )
            db.execute(
                """INSERT INTO events VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET
                       document=excluded.document,paper=COALESCE(excluded.paper,events.paper)""",
                (e["id"], json.dumps(e), blob),
            )
            member["notes"].insert(
                0, dict(message=e["title"] + " · Submitted", at=now())
            )
            self.store.save_personal(db, member)
        return {"id": e["id"]}

    def download(self, eid: str, request: Request):
        with self.store.transaction() as db:
            e = self.store.event(db, eid)
            role = self.sessions.role_of(db, request)
            check(
                e
                and e.get("paper")
                and (
                    role == "admin" or (role == "student" and e.get("owner") == STUDENT)
                ),
                403,
                "Access denied.",
            )
            blob = db.execute("SELECT paper FROM events WHERE id=?", (eid,)).fetchone()[
                0
            ]
            check(blob is not None, 404, "Attachment unavailable.")
        return Response(
            blob,
            media_type="application/octet-stream",
            headers={
                "Content-Disposition": "attachment; filename*=UTF-8''"
                + quote(e["paper"], safe="")
            },
        )

    def review(self, eid: str, payload: dict, request: Request):
        with self.store.transaction(True) as db:
            self.sessions.require(db, request, "admin")
            e = self.store.event(db, eid)
            check(e and e.get("owner"), 404, "Proposal unavailable.")
            decision = payload.get("decision")
            options = {
                "Submitted": ["Approved", "Rejected", "Needs amendments"],
                "Approved": ["Published"],
            }
            check(
                decision in options.get(e["status"], []),
                409,
                "This decision is unavailable for the current status.",
            )
            reason = str(payload.get("reason", "")).strip()
            check(
                len(reason) <= 1000
                and (reason or decision in ("Approved", "Published")),
                422,
                "Provide a review reason.",
            )
            e.update(status=decision, reviewNote=reason)
            e["history"].append(
                dict(action=decision, at=now(), by="Demo administrator", reason=reason)
            )
            db.execute("UPDATE events SET document=? WHERE id=?", (json.dumps(e), eid))
            if e["owner"] == STUDENT:
                data = self.store.personal(db)
                data["notes"].insert(
                    0, dict(message=e["title"] + " · " + decision, at=now())
                )
                self.store.save_personal(db, data)
        return {"ok": True}
