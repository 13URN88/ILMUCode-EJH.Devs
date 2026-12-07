"""Read model consumed by the original interactive frontend."""
import json
from datetime import datetime

from ..core import Service, utc
from .events import registration_cutoff

PUBLIC = "id,usertag,name,university,skills,interests,portfolio,avatar_url,linkedin_url,updated_at"


class Dashboard(Service):
    def snapshot(self):
        uid = self.actor.id
        records = self.rows("SELECT * FROM events WHERE deleted_at IS NULL AND "
                            "(status='Published' OR created_by=? OR ?=1)",uid,int(self.actor.admin))
        events = []
        for row in records:
            event = json.loads(row["data"])
            if not self.actor.admin and row["created_by"] != uid:
                event.pop("contact", None)
            events.append(dict(event, id=row["id"], owner=row["created_by"], status=row["status"],
                               starts=row["starts"], ends=row["ends"], formUrl=row["registration_url"],
                               registration_closes_at=utc(registration_cutoff(datetime.fromisoformat(row["starts"])))))
        owned = {e["id"] for e in events if e["owner"] == uid}
        participation = self.rows("SELECT p.* FROM event_participation p JOIN events e ON e.id=p.event_id "
                                  "WHERE e.deleted_at IS NULL AND e.status='Published' AND (p.user_id=? OR (e.created_by=? AND (p.result!='' OR p.registered_at IS NOT NULL)) "
                                  "OR p.verification_status='verified')",uid,uid)
        for i,record in enumerate(participation):
            if record["user_id"] != uid and record["event_id"] not in owned:
                participation[i] = {k:record[k] for k in ("user_id","event_id","result","verification_status")}
        return {
            "me":self.one(f"SELECT {PUBLIC},role,theme FROM users WHERE id=?",uid),
            "events":events, "profiles":self.rows(f"SELECT {PUBLIC},role FROM users"),
            "teams":self.rows("SELECT t.* FROM teams t JOIN events e ON e.id=t.event_id WHERE e.deleted_at IS NULL"),
            "members":self.rows("SELECT m.* FROM team_members m JOIN teams t ON t.id=m.team_id WHERE "
                                "m.status='approved' OR m.user_id=? OR t.host_id=?",uid,uid),
            "messages":self.rows("SELECT * FROM messages WHERE sender_id=? OR recipient_id=? ORDER BY created_at,id",uid,uid),
            "participation":participation,
            "notes":self.rows("SELECT * FROM notifications WHERE user_id=? ORDER BY created_at DESC,id DESC LIMIT 200",uid),
            "unread":self.one("SELECT count(*) AS n FROM notifications WHERE user_id=? AND is_read=0",uid)["n"],
        }
