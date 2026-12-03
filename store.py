"""SQLite persistence and fictional Eventlane catalogue."""

import json
import os
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).parent
CATALOGUE = json.loads((ROOT / "catalogue.json").read_text())
MYT = timezone(timedelta(hours=8))
STUDENT = "demo-student"


def now():
    return datetime.now(MYT).isoformat(timespec="seconds")


def personal_defaults():
    return dict(
        profile=dict(
            name="Aina Rahman",
            university="UKM",
            interests="Technology, research",
            skills="",
            portfolio="",
            visible=False,
        ),
        registrations={"event-8": "Attended"},
        saved=[],
        invites=[],
        notes=[],
        roadmap=None,
    )


class EventStore:
    """Owns transactions, catalogue records and student persistence."""

    def __init__(self, path=None):
        self.path = Path(
            path
            or os.environ.get("EVENTLANE_DB", ROOT / "instance" / "eventlane.sqlite3")
        )

    @contextmanager
    def transaction(self, write=False):
        path = self.path
        path.parent.mkdir(parents=True, exist_ok=True)
        db = sqlite3.connect(path, timeout=10)
        db.row_factory = sqlite3.Row
        try:
            with db:
                db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
                yield db
        finally:
            db.close()

    def initialize(self):
        with self.transaction(True) as db:
            db.execute(
                "CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY, document TEXT NOT NULL, paper BLOB)"
            )
            db.execute(
                "CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, document TEXT NOT NULL)"
            )
            db.execute(
                "CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, role TEXT, expires INTEGER)"
            )
            db.execute(
                "INSERT OR IGNORE INTO users VALUES (?,?)",
                (STUDENT, json.dumps(personal_defaults())),
            )
            if db.execute("SELECT 1 FROM events LIMIT 1").fetchone():
                return
            today = datetime.now(MYT).date()
            for seed in CATALOGUE["events"]:
                e = seed.copy()
                date = today + timedelta(days=e.pop("days"))
                e.update(
                    date=date.isoformat(),
                    deadline=(date - timedelta(days=int(date > today))).isoformat(),
                )
                db.execute(
                    "INSERT INTO events VALUES (?,?,NULL)", (e["id"], json.dumps(e))
                )
            for site, title, association, name, base in [
                (
                    "UMS",
                    "Sabah Student Research Showcase",
                    "Sabah Research Society",
                    "Farah Lim",
                    "event-3",
                ),
                (
                    "USM",
                    "Penang Graduate Skills Clinic",
                    "Graduate Careers Club",
                    "Adam Tan",
                    "event-1",
                ),
            ]:
                e = self.event(db, base)
                brief = f"{title}\n\nOrganised by {association} at {site}.\n\nSample kertas kerja for interface testing."
                e.update(
                    id="sample-" + site.lower(),
                    title=title,
                    association=association,
                    organiser=name,
                    description=brief,
                    owner="sample-" + site,
                    status="Submitted",
                    occupied=0,
                    paper="Sample proposal brief.txt",
                    fileKey=True,
                    history=[dict(action="Submitted", at=now(), by=name)],
                )
                db.execute(
                    "INSERT INTO events VALUES (?,?,?)",
                    (e["id"], json.dumps(e), brief.encode()),
                )

    @staticmethod
    def event(db, event_id):
        row = db.execute(
            "SELECT document FROM events WHERE id=?", (event_id,)
        ).fetchone()
        return json.loads(row[0]) if row else None

    @staticmethod
    def personal(db):
        return json.loads(
            db.execute("SELECT document FROM users WHERE id=?", (STUDENT,)).fetchone()[
                0
            ]
        )

    @staticmethod
    def save_personal(db, data):
        db.execute(
            "UPDATE users SET document=? WHERE id=?", (json.dumps(data), STUDENT)
        )
