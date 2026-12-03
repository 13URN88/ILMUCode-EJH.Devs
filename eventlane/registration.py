from datetime import date
from typing import Literal

from pydantic import BaseModel, Field

from .teams import RuleViolation


class RegistrationDecision(BaseModel):
    status: str
    deadline: date
    capacity: int = Field(ge=0)
    occupied: int = Field(ge=0)
    cancel: bool

    def resolve(self, today: date) -> Literal["Registered", "Waitlisted"] | None:
        if self.status != "Published" or self.deadline < today:
            raise RuleViolation("Registration is closed.")
        if self.cancel:
            return None
        return "Registered" if self.occupied < self.capacity else "Waitlisted"
