"""Shared types, local storage initialization and per-request transactions."""
from __future__ import annotations

import json
import os
import sqlite3
from contextlib import contextmanager, closing
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4

from dotenv import load_dotenv

BASE = Path(__file__).resolve().parent
RESOURCES = BASE / "resources"
load_dotenv(BASE.parent / ".env")
CATALOG = json.loads((RESOURCES / "catalog.json").read_text())
STATES = {campus[0]: campus[2] for campus in CATALOG["campuses"]}
MYT = timezone(timedelta(hours=8))


def identifier():
    return uuid4().hex


def utc(value=None):
    value = value or datetime.now(timezone.utc)
    return value.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


class AppError(Exception):
    def __init__(self, message, status=400):
        self.message = message
        self.status = status
        super().__init__(message)


def require(condition, message, status=400):
    if not condition:
        raise AppError(message, status)


@dataclass(frozen=True)
class Account:
    id: str
    role: str

    @property
    def admin(self):
        return self.role == "admin"


class Database:
    def __init__(self, folder=None):
        # This store is reserved for isolated tests. The deployed app uses
        # SupabaseDatabase and the public schema from the supplied SQL.
        self.folder = Path(folder or os.getenv("EVENTUALLY_DATA") or BASE.parent / "var").resolve()
        self.path = self.folder / "eventually.sqlite3"

    def connect(self):
        connection = sqlite3.connect(self.path, timeout=15)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys = ON")
        return connection

    @contextmanager
    def transaction(self, write=False):
        with closing(self.connect()) as db, db:
            db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
            yield db

    def initialize(self):
        self.folder.mkdir(parents=True, exist_ok=True)
        with closing(self.connect()) as db:
            db.execute("PRAGMA journal_mode=WAL")
            db.execute("BEGIN IMMEDIATE")
            with db:
                if db.execute("PRAGMA user_version").fetchone()[0] == 0:
                    for statement in (RESOURCES / "schema.sql").read_text().split(";"):
                        if statement.strip():
                            db.execute(statement)
                    self._seed(db)
                    db.execute("PRAGMA user_version=1")
                if db.execute("PRAGMA user_version").fetchone()[0] == 1:
                    db.execute("ALTER TABLE event_participation ADD COLUMN registered_at TEXT")
                    db.execute("PRAGMA user_version=2")
                if db.execute("PRAGMA user_version").fetchone()[0] == 2:
                    db.execute("ALTER TABLE users ADD COLUMN supabase_user_id TEXT")
                    db.execute("CREATE UNIQUE INDEX IF NOT EXISTS users_supabase_user_id "
                               "ON users(supabase_user_id) WHERE supabase_user_id IS NOT NULL")
                    db.execute("PRAGMA user_version=3")

    def _seed(self, db):
        sample = json.loads((RESOURCES / "demo.json").read_text())
        reference = date.fromisoformat(json.loads(sample["events"][0]["data"])["date"])
        shift = datetime.now(MYT).date() - reference
        for row in sample["events"]:
            detail = json.loads(row["data"])
            for key in ("date", "deadline"):
                detail[key] = (date.fromisoformat(detail[key]) + shift).isoformat()
            for key in ("starts", "ends"):
                row[key] = utc(datetime.fromisoformat(row[key]) + shift)
            row["data"] = json.dumps(detail)
        for table in ("users", "events", "teams", "team_members"):
            for row in sample[table]:
                columns = ", ".join(row)
                placeholders = ", ".join("?" for _ in row)
                db.execute(f"INSERT INTO {table} ({columns}) VALUES ({placeholders})", tuple(row.values()))


class Service:
    """Services share the current transaction, authenticated actor and validation helpers."""

    def __init__(self, db, actor):
        self.db = db
        self.actor = actor

    def one(self, sql, *params):
        row = self.db.execute(sql, params).fetchone()
        return dict(row) if row else None

    def rows(self, sql, *params):
        return [dict(row) for row in self.db.execute(sql, params)]

    def event(self, event_id):
        item = self.one("SELECT * FROM events WHERE id=? AND deleted_at IS NULL", event_id)
        require(item and (item["status"] == "Published" or self.actor.admin or
                          item["created_by"] == self.actor.id), "Event unavailable.", 404)
        return item

    def note(self, user_id, message):
        self.db.execute("INSERT INTO notifications(id,user_id,message) VALUES(?,?,?)",
                        (identifier(), user_id, message))

    def owned_file(self, key, kind):
        require(self.one("SELECT id FROM files WHERE id=? AND owner=? AND kind=?",
                         key, self.actor.id, kind), f"Upload the {kind} first.")
