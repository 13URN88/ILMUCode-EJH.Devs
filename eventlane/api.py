"""HTTP endpoints backed by the Supabase database."""
import asyncio
import base64
from functools import lru_cache
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi import Cookie, Depends, FastAPI, HTTPException, Request, Response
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
    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=6, max_length=72)


class SignUp(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=6, max_length=72)
    display_name: str = Field(default="", max_length=80)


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


@lru_cache(maxsize=1)
def get_store() -> SupabaseStore:
    return SupabaseStore()


@app.exception_handler(StoreError)
async def store_error(request: Request, error: StoreError):
    return JSONResponse(status_code=error.status_code, content={"detail": str(error)})


@app.exception_handler(RuleViolation)
async def conflict(request: Request, error: RuleViolation):
    return JSONResponse(status_code=409, content={"detail": str(error)})


def _session(eventlane_token: str | None = Cookie(default=None)) -> dict:
    user = get_store().resolve_session(eventlane_token or "")
    if not user:
        raise HTTPException(status_code=401, detail="Sign in to continue.")
    return user


@app.get("/api/health")
def health():
    campuses = get_store().campuses()
    return {"ok": True, "campuses": len(campuses)}


@app.get("/api/bootstrap")
def bootstrap(user: dict = Depends(_session)):
    return {
        "campuses": get_store().campuses(),
        "categories": [row["category_name"] for row in get_store().categories()],
    }


@app.post("/api/session")
def sign_in(command: SignIn, response: Response):
    profile = get_store().sign_in_with_password(command.email.strip().lower(), command.password)
    created = get_store().create_session(profile["user_id"])
    response.set_cookie(
        "eventlane_token",
        created["token"],
        httponly=True,
        samesite="lax",
        max_age=7 * 24 * 3600,
    )
    return get_store().profile(profile["user_id"])


@app.post("/api/signup")
def sign_up(command: SignUp, response: Response):
    profile = get_store().sign_up(command.email.strip().lower(), command.password, command.display_name.strip())
    created = get_store().create_session(profile["user_id"])
    response.set_cookie(
        "eventlane_token",
        created["token"],
        httponly=True,
        samesite="lax",
        max_age=7 * 24 * 3600,
    )
    return get_store().profile(profile["user_id"])


@app.post("/api/session/end")
def sign_out(response: Response, eventlane_token: str | None = Cookie(default=None)):
    # Always clear the browser cookie, even if Supabase is temporarily
    # unavailable while the server tries to revoke the hashed session.
    try:
        get_store().revoke_session(eventlane_token or "")
    except StoreError:
        pass
    response.delete_cookie("eventlane_token", path="/")
    return {"ok": True}


@app.get("/api/state")
async def state(user: dict = Depends(_session)):
    store = get_store()
    user_id = user["user_id"]
    profile, events, registrations, saved, campuses, categories = await asyncio.gather(
        asyncio.to_thread(store.profile, user_id),
        asyncio.to_thread(store.events, user_id, user["role"]),
        asyncio.to_thread(store.registrations, user_id),
        asyncio.to_thread(store.bookmarks, user_id),
        asyncio.to_thread(store.campuses),
        asyncio.to_thread(store.categories),
    )
    return {
        "profile": profile,
        "events": events,
        "registrations": registrations,
        "saved": saved,
        "campuses": campuses,
        "categories": categories,
    }


@app.get("/api/notifications")
def notifications(user: dict = Depends(_session)):
    return get_store().notifications(user["user_id"], mark_read=True)


@app.get("/api/roadmap")
def roadmap(user: dict = Depends(_session)):
    return get_store().roadmap(user["user_id"])


@app.get("/api/invitations")
def invitations(user: dict = Depends(_session)):
    return get_store().invitations(user["user_id"])


@app.get("/api/events")
def events(user: dict = Depends(_session)):
    return get_store().events()


@app.get("/api/events/{event_id}")
def one_event(event_id: str, user: dict = Depends(_session)):
    event = get_store().event(event_id)
    history = get_store().event_history(event_id)
    feedback = next((log["reason"] for log in reversed(history) if log.get("reason")), "")
    event["reviewNote"] = feedback
    event["history"] = history
    return {"event": event, "history": history}


@app.get("/api/events/{event_id}/attachments/{attachment_id}/download")
def download(event_id: str, attachment_id: str, user: dict = Depends(_session)):
    file = get_store().attachment(attachment_id)
    return Response(
        content=file["content"],
        media_type=file["content_type"],
        headers={"Content-Disposition": f'attachment; filename="{file["filename"]}"'},
    )


@app.post("/api/registration")
def registration(command: RegistrationCommand, user: dict = Depends(_session)):
    store = get_store()
    event = store.event(command.event_id, include_attachments=False)
    decision = RegistrationDecision(
        status=event["status"],
        deadline=event["deadline"],
        capacity=event["capacity"],
        occupied=event["occupied"],
        cancel=command.cancel,
    )
    decision.resolve(datetime.now(MYT).date())  # validates the rules before writing
    status = store.register(user["user_id"], command.event_id, command.cancel, event=event)
    return {"status": status, "occupied": event["occupied"]}


@app.post("/api/bookmarks")
def bookmark(command: BookmarkCommand, user: dict = Depends(_session)):
    saved = get_store().toggle_bookmark(user["user_id"], command.event_id)
    return {"saved": saved}


@app.post("/api/profile")
def update_profile(command: ProfileUpdate, user: dict = Depends(_session)):
    return get_store().update_profile(user["user_id"], command.model_dump())


@app.post("/api/roadmap")
def save_roadmap(command: RoadmapUpdate, user: dict = Depends(_session)):
    return get_store().save_roadmap(user["user_id"], command.goal)


@app.post("/api/roadmap/steps")
def toggle_step(command: RoadmapStepUpdate, user: dict = Depends(_session)):
    return get_store().toggle_roadmap_step(user["user_id"], command.index, command.done)


@app.post("/api/roadmap/delete")
def delete_roadmap(user: dict = Depends(_session)):
    get_store().delete_roadmap(user["user_id"])
    return {"ok": True}


@app.post("/api/teammates/invite")
def invite(command: BookmarkCommand, user: dict = Depends(_session)):
    return get_store().toggle_invitation(user["user_id"], command.event_id)


@app.get("/api/teammates")
def teammate_directory(user: dict = Depends(_session)):
    return get_store().teammates()


@app.post("/api/proposal")
def submit_proposal(command: ProposalSubmission, user: dict = Depends(_session)):
    if command.deadline > command.date:
        raise HTTPException(status_code=422, detail="Choose a registration deadline on or before the event date.")
    proposal = get_store().create_event(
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
        get_store().save_attachment(
            proposal["id"], command.paper_name or "proposal.pdf", command.paper_type, content, user["user_id"]
        )
    if command.qr_data:
        try:
            qr_content = base64.b64decode(command.qr_data)
        except ValueError:
            raise HTTPException(status_code=422, detail="The QR image could not be decoded.")
        get_store().save_attachment(
            proposal["id"], command.qr_name or "qr.png", command.qr_type or "image/png", qr_content, user["user_id"]
        )
    get_store().notify(user["user_id"], f"Proposal submitted · {command.title}")
    return proposal


@app.post("/api/review")
def review(command: ReviewDecision, user: dict = Depends(_session)):
    if user["role"] != "admin":
        raise HTTPException(status_code=403, detail="Administrator access is required.")
    event = get_store().event(command.event_id)
    if event["status"] != "Submitted":
        raise HTTPException(status_code=409, detail="Only submitted proposals can be reviewed.")
    if command.decision not in ("Approved", "Needs amendments", "Rejected"):
        raise HTTPException(status_code=422, detail="Unknown decision.")
    if command.decision != "Approved" and not command.reason.strip():
        raise HTTPException(status_code=422, detail="Enter a reason for the organiser.")
    return get_store().set_event_status(
        command.event_id, command.decision, user["user_id"], user["display_name"], command.reason.strip()
    )


@app.post("/api/publish")
def publish(command: BookmarkCommand, user: dict = Depends(_session)):
    if user["role"] != "admin":
        raise HTTPException(status_code=403, detail="Administrator access is required.")
    event = get_store().event(command.event_id)
    if event["status"] != "Approved":
        raise HTTPException(status_code=409, detail="Only approved proposals can be published.")
    updated = get_store().set_event_status(command.event_id, "Published", user["user_id"], user["display_name"])
    if event.get("owner"):
        get_store().notify(event["owner"], f"Published · {event['title']}")
    return updated


# --- Local team workspace endpoints (client-side feature, rules validated in Python) ---

@app.post("/api/teams", response_model=Team)
def create_team(command: CreateTeam, user: dict = Depends(_session)):
    return command.create(command.draft)


@app.post("/api/teams/{team_id}/membership", response_model=Team)
def change_membership(team_id: str, command: MembershipChange, user: dict = Depends(_session)):
    return command.change_membership(team_id, command.join)


@app.post("/api/registration-rule")
def registration_rule(command: RegistrationDecision, user: dict = Depends(_session)):
    return {"status": command.resolve(datetime.now(MYT).date())}


app.mount("/", StaticFiles(directory=Path(__file__).with_name("web"), html=True), name="web")
