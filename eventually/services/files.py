"""Atomic file and metadata storage with the same visibility rules as the site."""
from ..core import Service, identifier, require

IMAGES = {"image/png","image/jpeg"}
FORMATS = {
    "avatar": IMAGES, "qr": IMAGES,
    "certificate": IMAGES | {"application/pdf"},
    "paper": {"application/pdf","application/vnd.openxmlformats-officedocument.wordprocessingml.document"},
}
SIZE_LIMIT_MB = {"avatar": 2, "qr": 5, "certificate": 4, "paper": 4}


class Files(Service):
    @staticmethod
    def limit(kind, mime):
        require(mime in FORMATS.get(kind,set()), "Unsupported file type.")
        return SIZE_LIMIT_MB[kind] * 1024 * 1024

    def store(self, kind, mime, name, body):
        require(0 < len(body) <= self.limit(kind,mime), "File is empty or too large.")
        key = identifier()
        self.db.execute("INSERT INTO files VALUES(?,?,?,?,?)", (key,self.actor.id,kind,name[:140],mime))
        self.db.execute("INSERT INTO file_contents VALUES(?,?)", (key,body))
        return {"id":key}

    def get(self, key):
        f = self.one("SELECT * FROM files WHERE id=?",key)
        require(f,"File unavailable.",404)
        allowed = self.actor.admin or f["owner"] == self.actor.id
        if not allowed and f["kind"] == "avatar":
            allowed = self.one("SELECT id FROM users WHERE avatar_url=?",key)
        if not allowed and f["kind"] == "qr":
            allowed = self.one("SELECT id FROM events WHERE deleted_at IS NULL AND status='Published' "
                               "AND json_extract(data,'$.qrKey')=?",key)
        if not allowed and f["kind"] == "certificate":
            allowed = self.one("SELECT p.id FROM event_participation p JOIN events e ON e.id=p.event_id "
                               "WHERE p.certificate=? AND e.created_by=?",key,self.actor.id)
        require(allowed,"Access denied.",403)
        return f,self.one("SELECT body FROM file_contents WHERE id=?",key)["body"]
