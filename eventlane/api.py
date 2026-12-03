"""HTTP adapters for the local demo. Each browser owns its own workspace."""
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from .registration import RegistrationDecision
from .teams import RuleViolation, Team, TeamDraft, TeamWorkspace


class CreateTeam(TeamWorkspace):
    draft: TeamDraft


class MembershipChange(TeamWorkspace):
    join: bool


app = FastAPI(title="Eventlane")


@app.exception_handler(RuleViolation)
async def conflict(request, error):
    return JSONResponse(status_code=409, content={"detail": str(error)})


@app.post("/api/teams", response_model=Team)
def create_team(command: CreateTeam):
    return command.create(command.draft)


@app.post("/api/teams/{team_id}/membership", response_model=Team)
def change_membership(team_id: str, command: MembershipChange):
    return command.change_membership(team_id, command.join)


@app.post("/api/registration")
def registration(command: RegistrationDecision):
    today = datetime.now(timezone(timedelta(hours=8))).date()
    return {"status": command.resolve(today)}


app.mount("/", StaticFiles(directory=Path(__file__).with_name("web"), html=True), name="web")
