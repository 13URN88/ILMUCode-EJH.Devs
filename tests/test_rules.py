import unittest
from datetime import date

from eventlane.registration import RegistrationDecision
from eventlane.teams import RuleViolation, Team, TeamDraft, TeamWorkspace


class TeamTests(unittest.TestCase):
    def setUp(self):
        self.draft = TeamDraft(event="event-7", name="Bangi Builders", skills="UI/UX",
                               capacity=3, about="Build a campus guide.")
        self.team = Team(**self.draft.model_dump(), id="demo", occupied=2)
        self.workspace = TeamWorkspace(teams=[self.team])

    def test_join_and_leave(self):
        self.workspace.change_membership("demo", True)
        self.assertTrue(self.team.member)
        with self.assertRaises(RuleViolation):
            self.workspace.create(self.draft)
        self.workspace.change_membership("demo", False)
        self.assertFalse(self.team.member)

    def test_full_team(self):
        self.team.occupied = 3
        with self.assertRaises(RuleViolation):
            self.workspace.change_membership("demo", True)

    def test_request_and_cancel(self):
        self.team.policy = "request"
        self.workspace.change_membership("demo", True)
        self.assertTrue(self.team.requested)
        self.assertFalse(self.team.member)
        self.workspace.change_membership("demo", False)
        self.assertFalse(self.team.requested)

    def test_host_cannot_leave(self):
        hosted = self.workspace.create(self.draft)
        with self.assertRaises(RuleViolation):
            self.workspace.change_membership(hosted.id, False)


class RegistrationTests(unittest.TestCase):
    def test_registration_lifecycle(self):
        day = date(2026, 12, 3)
        decision = RegistrationDecision(status="Published", deadline=day,
                                        capacity=2, occupied=1, cancel=False)
        self.assertEqual(decision.resolve(day), "Registered")
        decision.occupied = 2
        self.assertEqual(decision.resolve(day), "Waitlisted")
        decision.cancel = True
        self.assertIsNone(decision.resolve(day))
        with self.assertRaises(RuleViolation):
            decision.resolve(date(2026, 12, 4))
