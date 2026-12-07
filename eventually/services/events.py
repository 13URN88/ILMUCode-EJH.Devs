"""Event proposals, moderation, participation history and verification."""
import json
import math
import re
from datetime import date, datetime, timedelta
from urllib.parse import urlsplit

from phonenumbers import NumberParseException, PhoneNumberFormat, format_number, is_valid_number_for_region, parse

from ..core import CATALOG, MYT, STATES, AppError, Service, identifier, require, utc


def registration_cutoff(starts):
    return starts - timedelta(minutes=2)


def malaysian_contact(value):
    contact = value.strip() if isinstance(value, str) else ""
    message = "Enter a valid Malaysian contact number, such as 012-345 6789 or +60 12-345 6789."
    require(re.fullmatch(r"\+?[0-9 ().-]{1,29}", contact), message)
    try:
        number = parse(contact, "MY")
    except NumberParseException:
        raise AppError(message) from None
    require(is_valid_number_for_region(number, "MY"), message)
    return format_number(number, PhoneNumberFormat.E164)


def organiser_fields(payload, previous, *, admin):
    if admin:
        name = str(payload.get("organiser_name", "")).strip()[:90] or previous.get("organiser_name", "")
        old_contact = previous.get("contact", "")
        contact = str(payload.get("contact", "")).strip() or old_contact
        if contact != old_contact:
            contact = malaysian_contact(contact)
    else:
        name = str(payload.get("organiser_name", "")).strip()
        require(name and len(name) <= 90 and isinstance(payload.get("organiser_name"), str),
                "Enter the student organiser’s name.")
        contact = malaysian_contact(payload.get("contact"))
    return {"organiser_name": name, "contact": contact}


class Events(Service):
    def post(self, b):
        old = self.event(b["id"]) if b.get("id") else None
        if old:
            admin_edit = self.actor.admin and old["status"] in {"Published", "Approved"}
            student_edit = (not self.actor.admin and old["created_by"] == self.actor.id and
                            old["status"] == "Needs amendments")
            require(admin_edit or student_edit, "This proposal cannot be edited.", 403)
        previous = json.loads(old["data"]) if old else {}
        data = previous.copy()
        for key in ("title","university","category","association","venue","date","time",
                    "eligibility","description","paper","qrKey","fileKey"):
            data[key] = b.get(key,"").strip()[:1200 if key == "description" else 180] or previous.get(key,"")
        data.update(organiser_fields(b, previous, admin=self.actor.admin))
        require(data["university"] in STATES and data["category"] in CATALOG["categories"]
                and all(data[k] for k in ("title","venue","description")), "Check the event details.")
        start = datetime.fromisoformat(data["date"] + "T" + data["time"])
        end = datetime.fromisoformat(b["end"])
        require(start.tzinfo is None and end.tzinfo is None and end > start, "Check the event dates and times.")
        data["deadline"] = registration_cutoff(start).date().isoformat()
        registration = b.get("formUrl","").strip()
        link = urlsplit(registration)
        require((link.scheme == "https" and link.hostname and not link.username and not link.password)
                or (not registration and old and not old["registration_url"]), "Enter an HTTPS registration URL.")
        for field, kind in (("qrKey","qr"),("fileKey","paper")):
            if not old or data[field] != previous.get(field,""):
                self.owned_file(data[field],kind)
        data["capacity"], data["fee"] = int(b["capacity"]), float(b["fee"])
        require(0 < data["capacity"] <= 5000 and math.isfinite(data["fee"]) and data["fee"] >= 0,
                "Invalid capacity or fee.")
        data["occupied"] = previous.get("occupied",0)
        data["history"] = [*previous.get("history",[]), {"action":"Updated" if old else "Submitted","at":utc()}]
        event_id = old["id"] if old else identifier()
        owner = old["created_by"] if old else self.actor.id
        status = (old["status"] if old else "Published") if self.actor.admin else "Submitted"
        self.db.execute(
            "INSERT INTO events VALUES(?,?,?,?,?,?,?,?,?,NULL) ON CONFLICT(id) DO UPDATE SET "
            "status=excluded.status,university=excluded.university,state=excluded.state,starts=excluded.starts,"
            "ends=excluded.ends,registration_url=excluded.registration_url,data=excluded.data",
            (event_id,owner,status,data["university"],STATES[data["university"]],utc(start.replace(tzinfo=MYT)),
             utc(end.replace(tzinfo=MYT)),registration,json.dumps(data)))
        return {"id":event_id}

    def decision(self, b):
        require(self.actor.admin,"Admin access required.",403)
        event = self.event(b["id"])
        require(event["status"] in {"Submitted","Needs amendments"} and
                b["status"] in {"Published","Rejected","Needs amendments"}, "Invalid review.")
        data = json.loads(event["data"])
        reason = b.get("reason","").strip()[:400]
        require(b["status"] != "Rejected" or reason, "Enter a reason for declining.")
        data.setdefault("history", []).append({"action": b["status"], "at": utc(),
                                              "reason": reason, "reviewer_id": self.actor.id})
        self.db.execute("UPDATE events SET status=?,data=? WHERE id=?", (b["status"],json.dumps(data),b["id"]))
        if event["created_by"]:
            self.note(event["created_by"], f"{data['title']} · {b['status']}")

    def delete(self, b):
        require(self.actor.admin,"Admin access required.",403)
        self.event(b["id"])
        self.db.execute("UPDATE events SET deleted_at=? WHERE id=?", (utc(), b["id"]))


class Participation(Service):
    def track(self, b):
        event = self.event(b["id"])
        require(event["status"] == "Published","Event unavailable.")
        self.db.execute("INSERT INTO event_participation(id,user_id,event_id) VALUES(?,?,?) "
                        "ON CONFLICT(user_id,event_id) DO NOTHING",
                        (identifier(),self.actor.id,event["id"]))

    def register(self, b):
        event = self.event(b["id"])
        cutoff = registration_cutoff(datetime.fromisoformat(event["starts"]))
        require(event["status"] == "Published" and utc() < utc(cutoff),
                "Registration closes 2 minutes before the event starts.")
        require(event["registration_url"], "External registration is unavailable.")
        self.track(b)
        self.db.execute("UPDATE event_participation SET registered_at=COALESCE(registered_at,?) "
                        "WHERE user_id=? AND event_id=?", (utc(), self.actor.id, event["id"]))

    def untrack(self, b):
        verified = self.one("SELECT id FROM event_participation WHERE user_id=? AND event_id=? "
                            "AND verification_status='verified'", self.actor.id, b["id"])
        require(not verified, "Verified achievements cannot be removed by participants.", 403)
        self.db.execute("DELETE FROM event_participation WHERE user_id=? AND event_id=?", (self.actor.id,b["id"]))

    def record(self, b):
        event = self.event(b["id"])
        require(event["starts"] <= utc(),"This event has not started.")
        part = self.one("SELECT id, verification_status FROM event_participation WHERE user_id=? AND event_id=?", self.actor.id,b["id"])
        require(part,"Save the event first.")
        if b["op"] == "attendance":
            require(b["status"] in {"Attended","Not attended"},"Invalid attendance.")
            self.db.execute("UPDATE event_participation SET attendance_status=? WHERE id=?", (b["status"],part["id"]))
            return
        require(part["verification_status"] != "verified",
                "Verified achievements cannot be replaced by participants.", 403)
        owner = event["created_by"]
        require(owner and owner != self.actor.id, "An independent event organiser must verify the achievement.")
        result = b["result"].strip()[:200]
        require(result,"Enter an achievement.")
        self.owned_file(b["certificate"],"certificate")
        self.db.execute("UPDATE event_participation SET result=?,certificate=?,verification_status='pending',"
                        "verified_by=NULL,verified_at=NULL,reason='' WHERE id=?", (result,b["certificate"],part["id"]))
        self.note(owner,"Achievement awaiting validation for " + json.loads(event["data"])["title"])

    def validate(self, b):
        part = self.one("SELECT * FROM event_participation WHERE id=?",b["id"])
        require(part,"Entry unavailable.",404)
        event = self.event(part["event_id"])
        require(event["created_by"] == self.actor.id and part["user_id"] != self.actor.id
                and ("event_id" not in b or b["event_id"] == part["event_id"])
                and event["status"] == "Published" and event["ends"] <= utc(),
                "Review unavailable.", 403)
        status = b["status"]
        require(status in {"verified", "rejected"}, "Invalid decision.")
        result = b.get("result", "").strip()
        if result:
            require(status == "verified" and part["registered_at"]
                    and result in {"Participation", "Finalist", "Winner"}, "Invalid achievement.")
        else:
            require(part["verification_status"] == "pending", "Review unavailable.", 403)
            result = part["result"]
        self.db.execute("UPDATE event_participation SET result=?,verification_status=?,verified_by=?,"
                        "verified_at=?,reason=? WHERE id=?",
                        (result, status, self.actor.id, utc(), b.get("reason", "")[:400], b["id"]))
        self.note(part["user_id"], f"Achievement {status} · {result}")
