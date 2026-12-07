"""Team membership, host approvals, personal profiles and direct messaging."""
import json
from urllib.parse import urlsplit

from ..core import Service, STATES, identifier, require, utc


def event_message_text(title, body):
    text = body.strip() if isinstance(body, str) else ""
    require(0 < len(text) <= 800, "Enter a message of up to 800 characters.")
    return f"About {title[:160]}\n\n{text}"


class Teams(Service):
    def get(self, key):
        team = self.one("SELECT t.* FROM teams t JOIN events e ON e.id=t.event_id "
                        "WHERE t.id=? AND e.status='Published' AND e.deleted_at IS NULL", key)
        require(team, "Team unavailable.", 404)
        return team

    def host(self, b):
        event = self.event(b["event"])
        require(event["status"] == "Published" and event["ends"] > utc(), "Choose a current event.")
        capacity = int(b["capacity"])
        require(2 <= capacity <= 20 and b["name"].strip(), "Check the team details.")
        key = identifier()
        self.db.execute("INSERT INTO teams VALUES(?,?,?,?,?,?,?,?)",
                        (key, event["id"], self.actor.id, b["name"].strip()[:60], capacity,
                         "request", b.get("skills","")[:400], b.get("about","")[:500]))
        self.db.execute("INSERT INTO team_members(team_id,user_id,status) VALUES(?,?,'approved')",
                        (key, self.actor.id))
        return {"id": key}

    def membership(self, b):
        team = self.get(b["id"])
        op = b["op"]
        host = self.actor.id == team["host_id"]
        reviewing = op in {"approve", "reject"}
        require(host if reviewing else not host, "Action unavailable for this account.", 403)
        member = b["user"] if reviewing else self.actor.id
        criteria = (team["id"], member)
        previous = self.one("SELECT status FROM team_members WHERE team_id=? AND user_id=?", *criteria)
        if op == "leave":
            self.db.execute("DELETE FROM team_members WHERE team_id=? AND user_id=?", criteria)
            return
        if reviewing:
            require(previous and previous["status"] == "pending", "There is no pending request.", 409)
        else:
            require(not previous or previous["status"] == "rejected", "Already joined or requested.", 409)
        if op == "reject":
            status = "rejected"
        else:
            count = self.one("SELECT count(*) AS n FROM team_members WHERE team_id=? AND status='approved'",
                             team["id"])["n"]
            require(count < team["capacity"], "The team is full.", 409)
            status = "approved" if op == "approve" else "pending"
        self.db.execute("INSERT INTO team_members(team_id,user_id,status) VALUES(?,?,?) "
                        "ON CONFLICT(team_id,user_id) DO UPDATE SET status=excluded.status", (*criteria,status))
        if op == "join":
            body = str(b.get("body", "")).strip()
            if body:
                self.db.execute("INSERT INTO messages(id,sender_id,recipient_id,body) VALUES(?,?,?,?)",
                                (identifier(), member, team["host_id"], f"Request to join {team['name']}: {body}"[:1000]))
        self.note(member if reviewing else team["host_id"], f"{team['name']} · membership {status}")


class Profiles(Service):
    def delete(self, b):
        require(self.actor.admin, "Admin access required.", 403)
        target = b.get("id")
        require(isinstance(target, str) and target, "Choose a user to delete.")
        require(target != self.actor.id, "You cannot delete your own account.", 403)
        require(self.one("SELECT id FROM users WHERE id=?", target), "User unavailable.", 404)

        for statement in (
            "UPDATE events SET created_by=NULL WHERE created_by=?",
            "UPDATE event_participation SET verified_by=NULL WHERE verified_by=?",
            "DELETE FROM team_members WHERE team_id IN (SELECT id FROM teams WHERE host_id=?)",
            "DELETE FROM team_members WHERE user_id=?",
            "DELETE FROM teams WHERE host_id=?",
            "DELETE FROM messages WHERE sender_id=?1 OR recipient_id=?1",
            "DELETE FROM event_participation WHERE user_id=?",
            "DELETE FROM notifications WHERE user_id=?",
            "DELETE FROM credentials WHERE user_id=?",
            "DELETE FROM sessions WHERE user_id=?",
            "DELETE FROM file_contents WHERE id IN (SELECT id FROM files WHERE owner=?)",
            "DELETE FROM files WHERE owner=?",
            "DELETE FROM users WHERE id=?",
        ):
            self.db.execute(statement, (target,))

    def change_photo(self, b):
        require(not b.get("id") or b["id"] == self.actor.id, "Access denied.", 403)
        avatar = b.get("avatar_url")
        self.owned_file(avatar, "avatar")
        self.db.execute("UPDATE users SET avatar_url=? WHERE id=?", (avatar, self.actor.id))

    def edit(self, b):
        target = b.get("id") or self.actor.id
        require(target == self.actor.id or self.actor.admin, "Access denied.", 403)
        profile = self.one("SELECT * FROM users WHERE id=?", target)
        require(profile, "Profile unavailable.", 404)
        name = b["name"].strip()
        require(name and b["university"] in STATES, "Enter a name and choose a university.")
        linkedin = b.get("linkedin_url","").strip()
        if linkedin:
            link = urlsplit(linkedin)
            require(link.scheme == "https" and link.hostname in {"linkedin.com","www.linkedin.com"}
                    and not link.username and not link.password, "Enter a LinkedIn profile URL.")
        avatar = b.get("avatar_url") or profile["avatar_url"]
        if avatar and avatar != profile["avatar_url"]:
            self.owned_file(avatar,"avatar")
        self.db.execute("UPDATE users SET name=?,university=?,linkedin_url=?,avatar_url=?,interests=?,"
                        "skills=?,portfolio=?,updated_at=? WHERE id=?",
                        (name[:90],b["university"],linkedin,avatar,b.get("interests","")[:400],
                         b.get("skills","")[:400],b.get("portfolio","")[:1000],utc(),target))

    def theme(self, b):
        require(b["theme"] in {"light","dark"}, "Unknown theme.")
        self.db.execute("UPDATE users SET theme=? WHERE id=?", (b["theme"],self.actor.id))

    def message(self, b):
        recipient, body = b["recipient"], b["body"].strip()
        require(body and recipient != self.actor.id, "Choose another account and enter a message.")
        require(self.one("SELECT id FROM users WHERE id=?", recipient), "Recipient unavailable.")
        self.db.execute("INSERT INTO messages(id,sender_id,recipient_id,body) VALUES(?,?,?,?)",
                        (identifier(),self.actor.id,recipient,body[:1000]))
        sender = self.one("SELECT name FROM users WHERE id=?", self.actor.id)["name"]
        self.note(recipient, f"New message from {sender}")

    def message_organiser(self, b):
        require(self.actor.role == "student", "Only students can use event messaging.", 403)
        event = self.event(b["id"])
        require(event["status"] == "Published", "Event unavailable.", 404)
        registration = self.one("SELECT registered_at FROM event_participation "
                                "WHERE user_id=? AND event_id=? AND registered_at IS NOT NULL",
                                self.actor.id, event["id"])
        require(registration, "Register for this event to contact the organiser.", 403)
        organiser = self.one("SELECT id,email FROM users WHERE id=? AND role='student'", event["created_by"])
        require(organiser and organiser["id"] != self.actor.id, "Student organiser unavailable.", 404)
        title = json.loads(event["data"])["title"]
        self.message({"recipient": organiser["id"], "body": event_message_text(title, b.get("body"))})
        return {"recipient": organiser["id"], "email_notice": (organiser["email"], title)}

    def read(self, b):
        self.db.execute("UPDATE notifications SET is_read=1 WHERE user_id=?", (self.actor.id,))
