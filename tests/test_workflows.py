"""Integration checks using separate browser cookie jars and a disposable SQLite file."""

import io
import tempfile
import unittest
import zipfile
from pathlib import Path

from fastapi.testclient import TestClient
from app import create_app
from store import now

HEADERS = {"X-Eventlane-Request": "1"}


class EventlaneTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        app = create_app(Path(tmp.name) / "test.sqlite")
        self.student = self.enterContext(TestClient(app, headers=HEADERS))
        self.admin = self.enterContext(TestClient(app, headers=HEADERS))
        self.guest = self.enterContext(TestClient(app, headers=HEADERS))
        for client, role in [(self.student, "student"), (self.admin, "admin")]:
            self.assertEqual(client.post("/api/session/" + role).status_code, 200)
        self.fields = dict(
            title="Campus lab",
            description="A student project",
            university="UKM",
            category="Technology",
            association="Tech club",
            venue="FTSM",
            contact="Demo organiser",
            eligibility="All students",
            date=now()[:10],
            deadline=now()[:10],
            time="10:00",
            capacity="10",
            fee="0",
        )

    def test_proposal_lifecycle(self):
        pdf = b"%PDF-1.4\n% Eventlane demonstration\n%%EOF"
        self.assertEqual(
            self.student.post("/api/proposals", data=self.fields).status_code, 422
        )
        response = self.student.post(
            "/api/proposals", data=self.fields, files={"paper": ("Original.pdf", pdf)}
        )
        self.assertEqual(response.status_code, 200, response.text)
        eid = response.json()["id"]
        path = "/api/proposals/" + eid
        self.assertFalse(
            any(e["id"] == eid for e in self.guest.get("/api/state").json()["events"])
        )
        self.assertEqual(self.guest.get(path + "/attachment").status_code, 403)
        downloaded = self.admin.get(path + "/attachment")
        self.assertEqual(downloaded.content, pdf)
        self.assertIn("Original.pdf", downloaded.headers["content-disposition"])

        def decide(value):
            return self.admin.post(
                path + "/review", json={"decision": value, "reason": "Test review"}
            )

        self.assertEqual(
            self.student.post(
                path + "/review", json={"decision": "Approved"}
            ).status_code,
            403,
        )
        self.assertEqual(decide("Published").status_code, 409)
        self.assertEqual(decide("Needs amendments").status_code, 200)
        self.assertEqual(
            self.student.post(
                "/api/proposals", data={**self.fields, "id": eid}
            ).status_code,
            200,
        )
        self.assertEqual(self.admin.get(path + "/attachment").content, pdf)
        self.assertEqual(decide("Needs amendments").status_code, 200)
        docx = io.BytesIO()
        with zipfile.ZipFile(docx, "w") as doc:
            doc.writestr("word/document.xml", "<document/>")
        res = self.student.post(
            "/api/proposals",
            data={**self.fields, "id": eid},
            files={"paper": ("Replacement.docx", docx.getvalue())},
        )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(decide("Approved").status_code, 200)
        self.assertEqual(decide("Published").status_code, 200)
        downloaded = self.admin.get(path + "/attachment")
        self.assertIn("Replacement.docx", downloaded.headers["content-disposition"])
        self.assertEqual(downloaded.content, docx.getvalue())
        self.assertEqual(self.guest.get(path + "/attachment").status_code, 403)
        self.assertTrue(
            any(e["id"] == eid for e in self.guest.get("/api/state").json()["events"])
        )
        self.assertEqual(
            self.student.post(
                "/api/student/registration", json={"id": eid}
            ).status_code,
            200,
        )
        self.assertEqual(
            self.student.get("/api/state").json()["registrations"][eid], "Registered"
        )

    def test_student_tools(self):
        for action, body in [
            ("bookmark", {"id": "event-1"}),
            ("invite", {"id": "amira"}),
            ("roadmap", {"goal": "Attend a hackathon"}),
            ("milestone", {"index": 0, "done": True}),
        ]:
            self.assertEqual(
                self.student.post("/api/student/" + action, json=body).status_code, 200
            )
        data = self.student.get("/api/state").json()
        self.assertTrue(data["roadmap"]["steps"][0]["done"])
        self.assertIn("amira", data["invites"])
        self.assertIn("event-1", data["saved"])
        self.assertEqual(
            self.student.get(
                "/api/proposals/sample-UMS/attachment".lower()
            ).status_code,
            403,
        )
        self.assertEqual(
            self.admin.get("/api/proposals/sample-ums/attachment").status_code, 200
        )
        for path in [
            "/",
            "/api/directory.js",
            "/app.js",
            "/geography.js",
            "/map.js",
            "/style.css",
            "/data.js",
        ]:
            self.assertEqual(self.guest.get(path).status_code, 200)
