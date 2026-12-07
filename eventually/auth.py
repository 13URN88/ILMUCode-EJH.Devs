"""Application profiles and sessions; Supabase Auth verifies configured email logins."""
import hashlib
import hmac
import secrets
import time

from .core import Account, identifier, require

COOKIE = "eventually_session"
LIFETIME = 3600 * 12
PROPOSAL_SESSION_GRACE = 120


class Accounts:
    def __init__(self, db):
        self.db = db

    @staticmethod
    def _derive(password, salt):
        return hashlib.scrypt(password.encode(), salt=salt, n=2**15, r=8, p=1,
                              maxmem=64 * 1024 * 1024, dklen=32)

    @staticmethod
    def _token_hash(token):
        return hashlib.sha256(token.encode()).hexdigest()

    def create(self, tag, name, email, role, password):
        require(10 <= len(password) <= 256, "Use a password between 10 and 256 characters.")
        uid = self.create_profile(tag, name, email, role)
        salt = secrets.token_bytes(16)
        self.db.execute("INSERT INTO credentials VALUES(?,?,?)", (uid, salt, self._derive(password, salt)))
        return uid

    def create_profile(self, tag, name, email, role):
        tag = tag.strip().casefold()
        email = email.strip()
        require(tag and name.strip() and "@" in email and role in {"student", "admin"},
                "Enter a usertag, name, email and valid role.")
        require(not self.db.execute("SELECT 1 FROM users WHERE usertag=?", (tag,)).fetchone(),
                "That usertag is already in use.")
        require(not self.db.execute("SELECT 1 FROM users WHERE lower(email)=?", (email.casefold(),)).fetchone(),
                "That email is already linked to an ILMUCode profile.")
        uid = identifier()
        self.db.execute("INSERT INTO users(id,email,usertag,name,role,theme) VALUES(?,?,?,?,?,'light')",
                        (uid, email, tag, name, role))
        return uid

    def login(self, tag, password):
        require(len(password) <= 256, "Invalid usertag or password.", 401)
        row = self.db.execute("SELECT c.* FROM credentials c JOIN users u ON u.id=c.user_id WHERE u.usertag=?",
                              (tag.strip().casefold(),)).fetchone()
        digest = self._derive(password, row["salt"] if row else bytes(16))
        require(row and hmac.compare_digest(digest, row["digest"]), "Invalid usertag or password.", 401)
        return self._start_session(row["user_id"])

    def login_email(self, email, password):
        require(len(password) <= 256, "Invalid email or password.", 401)
        rows = self.db.execute(
            "SELECT c.* FROM credentials c JOIN users u ON u.id=c.user_id WHERE lower(u.email)=? LIMIT 2",
            (email.strip().casefold(),),
        ).fetchall()
        row = rows[0] if len(rows) == 1 else None
        digest = self._derive(password, row["salt"] if row else bytes(16))
        require(row and hmac.compare_digest(digest, row["digest"]), "Invalid email or password.", 401)
        return self._start_session(row["user_id"])

    def link_supabase_user(self, email, auth_user_id, name=None, create_student=False):
        email = email.strip()
        auth_user_id = auth_user_id.strip()
        require(email and auth_user_id, "Supabase Auth returned an incomplete account.", 503)
        linked = self.db.execute(
            "SELECT id,email FROM users WHERE supabase_user_id=?", (auth_user_id,)
        ).fetchone()
        if linked:
            if linked["email"].casefold() != email.casefold():
                duplicate = self.db.execute(
                    "SELECT 1 FROM users WHERE lower(email)=? AND id<>? LIMIT 1",
                    (email.casefold(), linked["id"]),
                ).fetchone()
                require(not duplicate,
                        "Your Supabase email is already assigned to another ILMUCode profile.", 403)
                self.db.execute("UPDATE users SET email=? WHERE id=?",
                                (email, linked["id"]))
            return linked["id"]

        rows = self.db.execute(
            "SELECT id,supabase_user_id FROM users WHERE lower(email)=? LIMIT 2", (email.casefold(),)
        ).fetchall()
        if not rows and create_student:
            display_name = (name or email.split("@", 1)[0]).strip()[:90]
            profile_id = self.create_profile("supabase-" + auth_user_id, display_name, email, "student")
            self.db.execute("UPDATE users SET supabase_user_id=? WHERE id=?", (auth_user_id, profile_id))
            return profile_id
        require(len(rows) == 1,
                "More than one ILMUCode profile uses this email. Ask an admin to resolve the duplicate.", 403)
        require(not rows[0]["supabase_user_id"],
                "This ILMUCode profile is linked to a different Supabase account.", 403)
        self.db.execute("UPDATE users SET supabase_user_id=? WHERE id=?",
                        (auth_user_id, rows[0]["id"]))
        return rows[0]["id"]

    def login_supabase_user(self, email, auth_user_id):
        user_id = self.link_supabase_user(email, auth_user_id, create_student=True)
        return self._start_session(user_id)

    def _start_session(self, user_id):
        token = secrets.token_urlsafe(32)
        self.db.execute("DELETE FROM sessions WHERE expires<=?", (int(time.time()),))
        self.db.execute("INSERT INTO sessions VALUES(?,?,?)",
                        (self._token_hash(token), user_id, int(time.time()) + LIFETIME))
        return token

    def current(self, token):
        row = self.db.execute("SELECT u.id,u.role FROM sessions s JOIN users u ON u.id=s.user_id "
                              "WHERE s.token_hash=? AND s.expires>?", (self._token_hash(token), int(time.time()))).fetchone()
        require(row, "Sign in to continue.", 401)
        return Account(row["id"], row["role"])

    def extend_proposal_session(self, token, user_id):
        now = int(time.time())
        row = self.db.execute(
            "UPDATE sessions SET expires=MAX(expires,?) "
            "WHERE token_hash=? AND user_id=? AND expires>? "
            "AND user_id IN (SELECT id FROM users WHERE role='student') RETURNING expires",
            (now + PROPOSAL_SESSION_GRACE, self._token_hash(token), user_id, now),
        ).fetchone()
        require(row, "Sign in as the student who opened this proposal to continue.", 401)
        return row["expires"] - now

    def logout(self, token):
        self.db.execute("DELETE FROM sessions WHERE token_hash=?", (self._token_hash(token),))
