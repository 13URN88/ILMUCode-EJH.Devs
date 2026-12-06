"""Standalone authentication. The operator provisions student and admin accounts via CLI."""
import hashlib
import hmac
import secrets
import time

from .core import Account, identifier, require

COOKIE = "eventually_session"
LIFETIME = 3600 * 12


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
        tag = tag.strip().casefold()
        require(tag and name.strip() and "@" in email and role in {"student", "admin"},
                "Enter a usertag, name, email and valid role.")
        require(10 <= len(password) <= 256, "Use a password between 10 and 256 characters.")
        require(not self.db.execute("SELECT 1 FROM users WHERE usertag=?", (tag,)).fetchone(),
                "That usertag is already in use.")
        uid, salt = identifier(), secrets.token_bytes(16)
        self.db.execute("INSERT INTO users(id,email,usertag,name,role,theme) VALUES(?,?,?,?,?,'light')",
                        (uid, email, tag, name, role))
        self.db.execute("INSERT INTO credentials VALUES(?,?,?)", (uid, salt, self._derive(password, salt)))

    def login(self, tag, password):
        require(len(password) <= 256, "Invalid usertag or password.", 401)
        row = self.db.execute("SELECT c.* FROM credentials c JOIN users u ON u.id=c.user_id WHERE u.usertag=?",
                              (tag.strip().casefold(),)).fetchone()
        digest = self._derive(password, row["salt"] if row else bytes(16))
        require(row and hmac.compare_digest(digest, row["digest"]), "Invalid usertag or password.", 401)
        token = secrets.token_urlsafe(32)
        self.db.execute("DELETE FROM sessions WHERE expires<=?", (int(time.time()),))
        self.db.execute("INSERT INTO sessions VALUES(?,?,?)",
                        (self._token_hash(token), row["user_id"], int(time.time()) + LIFETIME))
        return token

    def current(self, token):
        row = self.db.execute("SELECT u.id,u.role FROM sessions s JOIN users u ON u.id=s.user_id "
                              "WHERE s.token_hash=? AND s.expires>?", (self._token_hash(token), int(time.time()))).fetchone()
        require(row, "Sign in to continue.", 401)
        return Account(row["id"], row["role"])

    def logout(self, token):
        self.db.execute("DELETE FROM sessions WHERE token_hash=?", (self._token_hash(token),))
