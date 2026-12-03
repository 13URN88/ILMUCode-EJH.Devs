"""Domain models and rules for the single-student demo workspace."""
from typing import Literal
from uuid import uuid4

from pydantic import BaseModel, ConfigDict, Field


class RuleViolation(ValueError):
    """The requested change conflicts with the current workspace state."""


class TeamDraft(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    event: str = Field(min_length=1)
    name: str = Field(min_length=1, max_length=60)
    skills: str = Field(min_length=1, max_length=120)
    capacity: int = Field(ge=2, le=20)
    about: str = Field(min_length=1, max_length=500)
    policy: Literal["open", "request"] = "open"


class Team(TeamDraft):
    id: str
    about: str = ""  # Early exports did not store descriptions.
    occupied: int = Field(default=0, ge=0)
    people: list[str] | None = None
    messages: list[str] = Field(default_factory=list)
    host: bool = False
    member: bool = False
    requested: bool = False

    def leave(self) -> None:
        if self.host:
            raise RuleViolation("The host must remain on the team.")
        self.member = False
        self.requested = False

    def join(self) -> None:
        if self.occupied >= self.capacity:
            raise RuleViolation("This team is full.")
        self.requested = self.policy == "request"
        self.member = not self.requested


class TeamWorkspace(BaseModel):
    teams: list[Team]

    def find(self, team_id: str) -> Team:
        for team in self.teams:
            if team.id == team_id:
                return team
        raise RuleViolation("This team is unavailable.")

    def require_free_membership(self, event: str) -> None:
        if any(t.event == event and (t.member or t.requested) for t in self.teams):
            raise RuleViolation("You already joined or requested a team for this event.")

    def create(self, draft: TeamDraft) -> Team:
        self.require_free_membership(draft.event)
        team = Team(**draft.model_dump(), id=str(uuid4()), member=True, host=True)
        self.teams.append(team)
        return team

    def change_membership(self, team_id: str, join: bool) -> Team:
        team = self.find(team_id)
        if not join:
            team.leave()
        elif not (team.member or team.requested):
            self.require_free_membership(team.event)
            team.join()
        return team
