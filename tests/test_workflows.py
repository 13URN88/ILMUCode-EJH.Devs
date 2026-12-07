"""Regression checks using independent authenticated clients and a temporary database."""
import tempfile
import time
import unittest
from unittest.mock import patch
from datetime import datetime, timedelta

import httpx
from fastapi.testclient import TestClient

from eventually.api import create_app
from eventually.auth import Accounts, COOKIE, PROPOSAL_SESSION_GRACE
from eventually.core import Database, MYT, utc


class WorkflowTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.store = Database(folder.name)
        self.store.initialize()
        self.app = create_app(folder.name)
        self.origin = {"Origin":"http://testserver"}
        self.clients = {}
        with self.store.transaction(write=True) as db:
            for tag in ("admin","host","student"):
                Accounts(db).create(tag,tag.title(),tag+"@example.test",
                                    "admin" if tag == "admin" else "student","Only-for-this-test!")
        for tag in ("admin","host","student"):
            client = TestClient(self.app)
            self.addCleanup(client.close)
            self.clients[tag] = client
            r = client.post("/login",data={"usertag":tag,"password":"Only-for-this-test!"},
                            headers=self.origin, follow_redirects=False)
            self.assertEqual(r.status_code,303,r.text)

    def state(self, tag):
        return self.clients[tag].get("/api/state").json()

    def act(self, tag, op, expected=200, **fields):
        r = self.clients[tag].post("/api/action",json=dict(fields,op=op),headers=self.origin)
        self.assertEqual(r.status_code,expected,r.text)
        return r.json()

    def upload(self, tag, kind, mime):
        r = self.clients[tag].post("/api/upload",params={"kind":kind},content=b"test file",
                                   headers={**self.origin,"Content-Type":mime,"X-File-Name":"fixture"})
        self.assertEqual(r.status_code,200,r.text)
        return r.json()["id"]

    def test_proposal_upload_reports_size_limit(self):
        response = self.clients["student"].post("/api/upload?kind=paper", content=b"x" * (4 * 1024 * 1024 + 1),
                                                headers={**self.origin, "Content-Type": "application/pdf"})
        self.assertEqual(response.status_code, 413)
        self.assertEqual(response.json(), {"error": "File too large."})

    def test_registration_qr_upload_accepts_up_to_five_mb(self):
        client = self.clients["student"]
        payload = b"x" * (5 * 1024 * 1024)
        headers = {**self.origin, "Content-Type": "image/png"}

        accepted = client.post("/api/upload?kind=qr", content=payload, headers=headers)
        self.assertEqual(accepted.status_code, 200, accepted.text)
        image = client.get("/api/file/" + accepted.json()["id"])
        self.assertEqual(image.status_code, 200)
        self.assertEqual(image.content, payload)

        rejected = client.post("/api/upload?kind=qr", content=payload + b"x", headers=headers)
        self.assertEqual(rejected.status_code, 413)

    def test_proposal_session_grace_extends_only_an_active_student_session(self):
        student = self.clients["student"]
        student_id = self.state("student")["me"]["id"]
        host_id = self.state("host")["me"]["id"]
        path = "/api/session/event-proposal"
        token_hash = Accounts._token_hash(student.cookies[COOKIE])

        normal = student.post(path, headers=self.origin, json={"user_id": student_id})
        self.assertGreater(normal.json()["seconds_remaining"], PROPOSAL_SESSION_GRACE)
        with self.store.transaction(write=True) as db:
            db.execute("UPDATE sessions SET expires=? WHERE token_hash=?", (int(time.time()) + 20, token_hash))
        mismatched = student.post(path, headers=self.origin, json={"user_id": host_id})
        self.assertEqual(mismatched.status_code, 401)

        extended = student.post(path, headers=self.origin, json={"user_id": student_id})
        self.assertEqual(extended.json()["seconds_remaining"], PROPOSAL_SESSION_GRACE)
        self.assertIn(f"Max-Age={PROPOSAL_SESSION_GRACE}", extended.headers["set-cookie"])
        with self.store.transaction(write=True) as db:
            expiry = db.execute("SELECT expires FROM sessions WHERE token_hash=?", (token_hash,)).fetchone()["expires"]
            self.assertGreaterEqual(expiry, int(time.time()) + PROPOSAL_SESSION_GRACE - 1)
            db.execute("UPDATE sessions SET expires=? WHERE token_hash=?", (int(time.time()) - 1, token_hash))
        expired = student.post(path, headers=self.origin, json={"user_id": student_id})
        self.assertEqual(expired.status_code, 401)
        self.assertNotIn("set-cookie", expired.headers)

    def test_login_shell_and_roles(self):
        c = self.clients["student"]
        self.assertIn('id="discover-layout"',c.get("/").text)
        self.assertEqual(self.state("student")["me"]["role"],"student")
        self.assertEqual(self.state("admin")["me"]["role"],"admin")
        event_id = self.state("student")["events"][0]["id"]
        self.act("student","delete-event",403,id=event_id)
        self.assertEqual(c.post("/api/action",json={"op":"read"}).status_code,403)
        self.assertEqual(c.post("/logout",headers=self.origin,follow_redirects=False).status_code,303)
        self.assertEqual(c.get("/api/state").status_code,401)

    def test_student_can_replace_own_profile_photo_without_editing_details(self):
        original = self.state("student")["me"]
        first = self.upload("student", "avatar", "image/png")
        second = self.upload("student", "avatar", "image/jpeg")
        self.act("student", "profile-photo", avatar_url=first)
        self.act("student", "profile-photo", avatar_url=second)
        self.assertEqual(self.state("student")["me"], dict(original, avatar_url=second))
        host_id = self.state("host")["me"]["id"]
        self.act("student", "profile-photo", 403, id=host_id, avatar_url=first)
        self.act("host", "profile-photo", 400, avatar_url=second)

    def test_admin_can_delete_another_account_and_revoke_its_session(self):
        host = self.state("host")["me"]["id"]
        admin = self.state("admin")["me"]["id"]
        self.act("student", "delete-user", 403, id=host)
        self.act("admin", "delete-user", 403, id=admin)
        self.act("host", "host", event="event-7", capacity=2, name="Team", mode="open")
        self.act("host", "message", recipient=self.state("student")["me"]["id"], body="Hello!")
        self.upload("host", "avatar", "image/png")

        self.act("admin", "delete-user", id=host)
        self.assertNotIn(host, {profile["id"] for profile in self.state("admin")["profiles"]})
        self.assertFalse(any(team["host_id"] == host for team in self.state("student")["teams"]))
        self.assertEqual(self.state("student")["messages"], [])
        self.assertEqual(self.clients["host"].get("/api/state").status_code, 401)
        login = self.clients["host"].post(
            "/login", headers=self.origin, data={"usertag": "host", "password": "Only-for-this-test!"},
        )
        self.assertEqual(login.status_code, 401)
        self.act("admin", "delete-user", 404, id=host)

    def test_deleted_catalog_event_disappears_for_admin_and_students(self):
        event = next(event for event in self.state("student")["events"] if event["owner"] is None)
        self.act("student", "track", id=event["id"])
        self.act("admin", "delete-event", id=event["id"])

        for user in ("admin", "student"):
            state = self.state(user)
            self.assertNotIn(event["id"], {item["id"] for item in state["events"]})
            self.assertNotIn(event["id"], {record["event_id"] for record in state["participation"]})
        self.act("admin", "post", 404, id=event["id"])

    def test_teams_profiles_and_messaging(self):
        user = self.state("student")["me"]["id"]
        host = self.state("host")["me"]["id"]
        avatar = self.upload("student","avatar","image/png")
        self.act("student","profile",name="Student B",university="UKM",avatar_url=avatar)
        self.assertEqual(self.clients["host"].get("/api/file/"+avatar).status_code,200)
        self.act("student","theme",theme="light")
        self.assertEqual(self.state("student")["me"]["theme"],"light")
        for legacy_mode in (False, True):
            fields = {"mode": "open"} if legacy_mode else {}
            team = self.act("host", "host", event="event-7", capacity=2, name="Team", **fields)["id"]
            stored_team = next(t for t in self.state("student")["teams"] if t["id"] == team)
            self.assertEqual(stored_team["join_mode"], "request")
            if legacy_mode:
                with self.store.transaction(write=True) as db:
                    db.execute("UPDATE teams SET join_mode='open' WHERE id=?", (team,))

            self.act("student", "join", id=team, status="approved")
            host_state = self.state("host")
            members = {m["user_id"]: m["status"] for m in host_state["members"] if m["team_id"] == team}
            self.assertEqual(members, {host: "approved", user: "pending"})
            self.assertGreater(host_state["unread"], 0)
            self.act("student", "approve", 403, id=team, user=user)
            self.act("admin", "approve", 403, id=team, user=user)
            self.act("host", "reject", id=team, user=user)
            self.act("student", "join", id=team, body="I'd like to join.")
            self.assertEqual(self.state("host")["messages"][-1]["body"], "Request to join Team: I'd like to join.")
            self.act("host", "approve", id=team, user=user)
            approved = next(m for m in self.state("student")["members"]
                            if m["team_id"] == team and m["user_id"] == user)
            self.assertEqual(approved["status"], "approved")
            self.act("admin", "join", 409, id=team)
            self.act("student", "leave", id=team)
        self.act("student","message",recipient=host,body="Hello!")
        self.assertIn("Hello!", {message["body"] for message in self.state("host")["messages"]})
        self.assertGreater(self.state("host")["unread"],0)
        self.act("host","read")
        self.assertEqual(self.state("host")["unread"],0)

    def test_registered_student_can_message_organiser_and_trigger_email(self):
        event_id = "event-7"
        host_id = self.state("host")["me"]["id"]
        admin_id = self.state("admin")["me"]["id"]
        with self.store.transaction(write=True) as db:
            db.execute("UPDATE events SET created_by=?,registration_url=? WHERE id=?",
                       (host_id, "https://example.org/register", event_id))
        event = next(e for e in self.state("student")["events"] if e["id"] == event_id)
        mail_settings = {"RESEND_API_KEY": "test-key", "MAIL_FROM": "events@example.test",
                         "EVENTUALLY_ORIGIN": "http://testserver"}
        with patch.dict("os.environ", mail_settings), patch("eventually.api.httpx.post") as send:
            self.act("student", "track", id=event_id)
            self.act("student", "message-organiser", 403, id=event_id, body="Where is the venue?")
            send.assert_not_called()
            before_cutoff = datetime.fromisoformat(event["registration_closes_at"]) - timedelta(seconds=1)
            with patch("eventually.services.events.utc", side_effect=lambda value=None: utc(value or before_cutoff)):
                self.act("student", "register", id=event_id)
            result = self.act("student", "message-organiser", id=event_id,
                              recipient=admin_id, body="Where is the venue?")
            self.assertEqual(result, {"recipient": host_id})
            send.assert_called_once()
            email = send.call_args.kwargs["json"]
            self.assertEqual(email["to"], ["host@example.test"])
            self.assertIn(event["title"], email["text"])
            self.assertNotIn("Where is the venue?", email["text"])

            send.side_effect = httpx.ConnectError("Email service unavailable")
            result = self.act("student", "message-organiser", id=event_id, body="What should I bring?")
            self.assertIn("could not be delivered", result["warning"])

        inbox = self.state("host")
        self.assertEqual(len(inbox["messages"]), 2)
        self.assertTrue(any("Where is the venue?" in message["body"] for message in inbox["messages"]))
        self.assertTrue(any("What should I bring?" in message["body"] for message in inbox["messages"]))
        self.assertGreater(inbox["unread"], 0)
        self.assertEqual(self.state("admin")["messages"], [])

    def test_proposal_and_achievement(self):
        qr = self.upload("host","qr","image/png")
        paper = self.upload("host","paper","application/pdf")
        day = (datetime.now(MYT)-timedelta(days=1)).date().isoformat()
        proposal = dict(title="Campus contest", university="UKM", category="Technology",
                        description="Student presentations", venue="Hall", date=day, time="09:00",
                        end=day+"T12:00", capacity=20, fee=0, qrKey=qr, fileKey=paper, paper="brief.pdf",
                        formUrl="https://example.org/register")
        self.act("host", "post", 400, **proposal, contact="+60 12-345 6789")
        self.act("host", "post", 400, **proposal, organiser_name="Student Organiser", contact="not a phone")
        self.act("host", "post", 400, **proposal, organiser_name="Student Organiser", contact="+65 9123 4567")
        event = self.act("host", "post", **proposal, organiser_name="Student Organiser", contact="012-345 6789")["id"]
        self.assertNotIn(event,[e["id"] for e in self.state("student")["events"]])
        admin_event = next(e for e in self.state("admin")["events"] if e["id"] == event)
        self.assertEqual(admin_event["organiser_name"], "Student Organiser")
        self.assertEqual(admin_event["contact"], "+60123456789")
        self.assertEqual(self.clients["student"].get("/api/file/"+qr).status_code,403)
        self.assertEqual(self.clients["student"].get("/api/file/"+paper).status_code,403)
        self.assertEqual(self.clients["admin"].get("/api/file/"+paper).content,b"test file")
        self.act("admin", "decision", 400, id=event, status="Rejected")
        self.act("student", "decision", 403, id=event, status="Published")
        self.act("admin","decision",id=event,status="Published")
        public_event = next(e for e in self.state("student")["events"] if e["id"] == event)
        self.assertNotIn("contact", public_event)
        self.assertEqual(public_event["qrKey"], qr)
        self.assertEqual(self.clients["student"].get("/api/file/"+qr).content, b"test file")
        cutoff = datetime.fromisoformat(day+"T08:58").replace(tzinfo=MYT)
        self.assertEqual(public_event["registration_closes_at"], utc(cutoff))
        with patch("eventually.services.events.utc", side_effect=lambda value=None: utc(value or cutoff)):
            self.act("student", "register", 400, id=event)
        before_cutoff = cutoff - timedelta(seconds=1)
        with patch("eventually.services.events.utc", side_effect=lambda value=None: utc(value or before_cutoff)):
            self.act("student", "register", id=event)
        self.assertTrue(self.state("host")["participation"][0]["registered_at"])
        self.assertEqual(self.state("admin")["participation"], [])
        self.act("student","attendance",id=event,status="Attended")
        self.act("student","achievement",400,id=event,result="Finalist",certificate="")
        cert = self.upload("student","certificate","application/pdf")
        self.act("student","achievement",id=event,result="Finalist",certificate=cert)
        part = self.state("host")["participation"][0]
        self.assertEqual(part["verification_status"],"pending")
        self.assertEqual(self.clients["host"].get("/api/file/"+cert).status_code,200)
        self.act("host", "validate", 403, id=part["id"], event_id="another-event",
                 status="verified", result="Winner")
        self.act("student", "validate", 403, id=part["id"], event_id=event,
                 status="verified", result="Winner")
        self.act("host", "validate", id=part["id"], event_id=event,
                 status="verified", result="Finalist")
        self.assertEqual(self.state("student")["participation"][0]["verification_status"],"verified")
        self.act("student","achievement",403,id=event,result="Winner",certificate=cert)
        self.act("student","untrack",403,id=event)
        self.assertEqual(self.state("student")["participation"][0]["result"], "Finalist")
        self.act("admin","delete-event",id=event)
        self.assertNotIn(event,[e["id"] for e in self.state("student")["events"]])


if __name__ == "__main__":
    unittest.main()
