CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT NOT NULL, usertag TEXT NOT NULL UNIQUE, name TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'student', university TEXT DEFAULT '', skills TEXT DEFAULT '', interests TEXT DEFAULT '', portfolio TEXT DEFAULT '', avatar_url TEXT DEFAULT '', linkedin_url TEXT DEFAULT '', theme TEXT DEFAULT 'dark', updated_at TEXT);
--> statement-breakpoint
CREATE TABLE events (id TEXT PRIMARY KEY, created_by TEXT REFERENCES users(id), status TEXT NOT NULL, university TEXT NOT NULL, state TEXT NOT NULL, starts TEXT NOT NULL, ends TEXT NOT NULL, registration_url TEXT NOT NULL, data TEXT NOT NULL, deleted_at TEXT);
--> statement-breakpoint
CREATE TABLE teams (id TEXT PRIMARY KEY,event_id TEXT NOT NULL REFERENCES events(id),host_id TEXT NOT NULL REFERENCES users(id),name TEXT NOT NULL,capacity INTEGER NOT NULL CHECK(capacity BETWEEN 2 AND 20),join_mode TEXT NOT NULL,skills TEXT NOT NULL,about TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE team_members (team_id TEXT NOT NULL REFERENCES teams(id), user_id TEXT NOT NULL REFERENCES users(id),status TEXT NOT NULL,joined_at TEXT DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(team_id,user_id));
--> statement-breakpoint
CREATE TABLE messages (id TEXT PRIMARY KEY,sender_id TEXT NOT NULL REFERENCES users(id),recipient_id TEXT NOT NULL REFERENCES users(id),body TEXT NOT NULL,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
--> statement-breakpoint
CREATE TABLE event_participation (id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),event_id TEXT NOT NULL REFERENCES events(id),attendance_status TEXT DEFAULT '',result TEXT DEFAULT '',certificate TEXT DEFAULT '',verification_status TEXT DEFAULT '',verified_by TEXT,verified_at TEXT,reason TEXT DEFAULT '',UNIQUE(user_id,event_id));
--> statement-breakpoint
CREATE TABLE notifications (id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),message TEXT NOT NULL,is_read INTEGER DEFAULT 0,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
--> statement-breakpoint
CREATE TABLE files (id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES users(id),kind TEXT NOT NULL,name TEXT NOT NULL,mime TEXT NOT NULL);
--> statement-breakpoint
CREATE INDEX membership_user ON team_members(user_id,status);
--> statement-breakpoint
CREATE INDEX notifications_user ON notifications(user_id,is_read);
CREATE TABLE credentials (user_id TEXT PRIMARY KEY REFERENCES users(id), salt BLOB NOT NULL, digest BLOB NOT NULL);
CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires INTEGER NOT NULL);
CREATE TABLE file_contents (id TEXT PRIMARY KEY REFERENCES files(id), body BLOB NOT NULL);
