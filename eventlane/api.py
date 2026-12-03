"""HTTP endpoints backed by the Supabase database."""
import base64
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi import Cookie, FastAPI, HTTPException, Request, Response
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .registration import RegistrationDecision
from .store import StoreError, SupabaseStore
from .teams import RuleViolation, Team, TeamDraft, TeamWorkspace

MYT = timezone(timedelta(hours=8))


class CreateTeam(TeamWorkspace):
    draft: TeamDraft


class MembershipChange(TeamWorkspace):
    join: bool


class SignIn(BaseModel):
    role: str


class RegistrationCommand(BaseModel):
    event_id: str
    cancel: bool = False


class BookmarkCommand(BaseModel):
    event_id: str


class ProfileUpdate(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    university: str
    interests: str = ""
    skills: str = ""
    portfolio: str = ""
    visible: bool = False


class RoadmapUpdate(BaseModel):
    goal: str = Field(min_length=1, max_length=160)


class RoadmapStepUpdate(BaseModel):
    index: int
    done: bool


class ProposalSubmission(BaseModel):
    title: str = Field(min_length=1, max_length=90)
    description: str = Field(min_length=1, max_length=1200)
    university: str
    category: str
    association: str = ""
    venue: str = ""
    date: str
    deadline: str
    time: str
    capacity: int = Field(ge=1, le=5000)
    fee: float = Field(ge=0, le=5000)
    eligibility: str = ""
    contact: str = ""
    formUrl: str = ""
    paper_name: str = ""
    paper_type: str = "application/octet-stream"
    paper_data: str = ""
    qr_name: str = ""
    qr_type: str = ""
    qr_data: str = ""


class ReviewDecision(BaseModel):
    event_id: str
    decision: str
    reason: str = ""


app = FastAPI(title="Eventlane")
store = SupabaseStore()


@app.exception_handler(StoreError)
async def store_error(request: Request, error: StoreError):
    return JSONResponse(status_code=error.status_code, content={"detail": str(error)})


@app.exception_handler(RuleViolation)
async def conflict(request: Request, error: RuleViolation):
    return JSONResponse(status_code=409, content={"detail": str(error)})


def _session(token: str | None) -> dict:
    user = store.resolve_session(token or "")
    if not user:
        raise HTTPException(status_code=401, detail="Sign in to continue.")
    return user


@app.get("/api/health")
def health():
    campuses = store.campuses()
    return {"ok": True, "campuses": len(campuses)}


@app.get("/api/bootstrap")
def bootstrap():
    return {
        "campuses": store.campuses(),
        "categories": [row["category_name"] for row in store.categories()],
    }


@app.post("/api/session")
def sign_in(command: SignIn, response: Response):
    if command.role not in ("student", "admin"):
        raise HTTPException(status_code=400, detail="Unknown demo role.")
    profile = store.demo_profile(command.role)
    created = store.create_session(profile["user_id"])
    response.set_cookie(
        "eventlane_token",
        created["token"],
        httponly=True,
        samesite="lax",
        max_age=7 * 24 * 3600,
    )
    return store.profile(profile["user_id"])


@app.post("/api/session/end")
def sign_out(response: Response, eventlane_token: str | None = Cookie(default=None)):
    store.revoke_session(eventlane_token or "")
    response.delete_cookie("eventlane_token")
    return {"ok": True}


@app.get("/api/state")
def state(eventlane_token: str | None = Cookie(default=None)):
    user = _session(eventlane_token)
    profile = store.profile(user["user_id"])
    return {
        "profile": profile,
        "events": store.events(),
        "registrations": store.registrations(user["user_id"]),
        "saved": store.bookmarks(user["user_id"]),
        "roadmap": store.roadmap(user["user_id"]),
        "notes": store.notifications(user["user_id"]),
        "invites": store.invitations(user["user_id"]),
    }


@app.get("/api/events")
def events():
    return store.events()


@app.get("/api/events/{event_id}")
def one_event(event_id: str):
    event = store.event(event_id)
    history = store.event_history(event_id)
    feedback = next((log["reason"] for log in reversed(history) if log.get("reason")), "")
    event["reviewNote"] = feedback
    event["history"] = history
    return {"event": event, "history": history}


@app.get("/api/events/{event_id}/attachments/{attachment_id}/download")
def download(event_id: str, attachment_id: str):
    file = store.attachment(attachment_id)
    return Response(
        content=file["content"],
        media_type=file["content_type"],
        headers={"Content-Disposition": f'attachment; filename="{file["filename"]}"'},
    )


@app.post("/api/registration")
def registration(command: RegistrationCommand, eventlane_token: str | None = Cookie(default=None)):
    user = _session(eventlane_token)
    event = store.event(command.event_id)
    decision = RegistrationDecision(
        status=event["status"],
        deadline=event["deadline"],
        capacity=event["capacity"],
        occupied=event["occupied"],
        cancel=command.cancel,
    )
    decision.resolve(datetime.now(MYT).date())  # validates the rules before writing
    status = store.register(user["user_id"], command.event_id, command.cancel)
    return {"status": status}


@app.post("/api/bookmarks")
def bookmark(command: BookmarkCommand, eventlane_token: str | None = Cookie(default=None)):
    user = _session(eventlane_token)
    saved = store.toggle_bookmark(user["user_id"], command.event_id)
    return {"saved": saved}


@app.post("/api/profile")
def update_profile(command: ProfileUpdate, eventlane_token: str | None = Cookie(default=None)):
    user = _session(eventlane_token)
    return store.update_profile(user["user_id"], command.model_dump())


@app.post("/api/roadmap")
def save_roadmap(command: RoadmapUpdate, eventlane_token: str | None = Cookie(default=None)):
    user = _session(eventlane_token)
    return store.save_roadmap(user["user_id"], command.goal)


@app.post("/api/roadmap/steps")
def toggle_step(command: RoadmapStepUpdate, eventlane_token: str | None = Cookie(default=None)):
    user = _session(eventlane_token)
    return store.toggle_roadmap_step(user["user_id"], command.index, command.done)


@app.post("/api/roadmap/delete")
def delete_roadmap(eventlane_token: str | None = Cookie(default=None)):
    user = _session(eventlane_token)
    store.delete_roadmap(user["user_id"])
    return {"ok": True}


@app.post("/api/teammates/invite")
def invite(command: BookmarkCommand, eventlane_token: str | None = Cookie(default=None)):
    user = _session(eventlane_token)
    return store.toggle_invitation(user["user_id"], command.event_id)


@app.get("/api/teammates")
def teammate_directory():
    return store.teammates()


@app.post("/api/proposal")
def submit_proposal(command: ProposalSubmission, eventlane_token: str | None = Cookie(default=None)):
    user = _session(eventlane_token)
    if command.deadline > command.date:
        raise HTTPException(status_code=422, detail="Choose a registration deadline on or before the event date.")
    proposal = store.create_event(
        {
            "title": command.title,
            "description": command.description,
            "campus_code": command.university,
            "category_name": command.category,
            "event_date": command.date,
            "registration_deadline": command.deadline,
            "event_time": command.time,
            "venue": command.venue,
            "association": command.association,
            "capacity": command.capacity,
            "fee": command.fee,
            "eligibility": command.eligibility,
            "contact": command.contact,
            "form_url": command.formUrl or None,
        },
        owner_user_id=user["user_id"],
        organiser_name=user["display_name"],
    )
    if command.paper_data:
        try:
            content = base64.b64decode(command.paper_data)
        except ValueError:
            raise HTTPException(status_code=422, detail="The attachment could not be decoded.")
        if len(content) > 5 * 1024 * 1024:
            raise HTTPException(status_code=422, detail="Choose a PDF or DOCX sample up to 5 MB.")
        store.save_attachment(
            proposal["id"], command.paper_name or "proposal.pdf", command.paper_type, content, user["user_id"]
        )
    if command.qr_data:
        try:
            qr_content = base64.b64decode(command.qr_data)
        except ValueError:
            raise HTTPException(status_code=422, detail="The QR image could not be decoded.")
        store.save_attachment(
            proposal["id"], command.qr_name or "qr.png", command.qr_type or "image/png", qr_content, user["user_id"]
        )
    store.notify(user["user_id"], f"Proposal submitted · {command.title}")
    return proposal


@app.post("/api/review")
def review(command: ReviewDecision, eventlane_token: str | None = Cookie(default=None)):
    user = _session(eventlane_token)
    if user["role"] != "admin":
        raise HTTPException(status_code=403, detail="Administrator access is required.")
    event = store.event(command.event_id)
    if event["status"] != "Submitted":
        raise HTTPException(status_code=409, detail="Only submitted proposals can be reviewed.")
    if command.decision not in ("Approved", "Needs amendments", "Rejected"):
        raise HTTPException(status_code=422, detail="Unknown decision.")
    if command.decision != "Approved" and not command.reason.strip():
        raise HTTPException(status_code=422, detail="Enter a reason for the organiser.")
    return store.set_event_status(
        command.event_id, command.decision, user["user_id"], user["display_name"], command.reason.strip()
    )


@app.post("/api/publish")
def publish(command: BookmarkCommand, eventlane_token: str | None = Cookie(default=None)):
    user = _session(eventlane_token)
    if user["role"] != "admin":
        raise HTTPException(status_code=403, detail="Administrator access is required.")
    event = store.event(command.event_id)
    if event["status"] != "Approved":
        raise HTTPException(status_code=409, detail="Only approved proposals can be published.")
    updated = store.set_event_status(command.event_id, "Published", user["user_id"], user["display_name"])
    if event.get("owner"):
        store.notify(event["owner"], f"Published · {event['title']}")
    return updated


# --- Local team workspace endpoints (client-side feature, rules validated in Python) ---

@app.post("/api/teams", response_model=Team)
def create_team(command: CreateTeam):
    return command.create(command.draft)


@app.post("/api/teams/{team_id}/membership", response_model=Team)
def change_membership(team_id: str, command: MembershipChange):
    return command.change_membership(team_id, command.join)


@app.post("/api/registration-rule")
def registration_rule(command: RegistrationDecision):
    return {"status": command.resolve(datetime.now(MYT).date())}


app.mount("/", StaticFiles(directory=Path(__file__).with_name("web"), html=True), name="web")
