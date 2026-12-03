"""Supabase connection settings, loaded from environment or .env."""
import os
from pathlib import Path


def _from_env_file() -> None:
    path = Path(__file__).resolve().parent.parent / ".env"
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


_from_env_file()

SUPABASE_URL = os.environ.get("SUPABASE_URL", "https://zfroyiclcomsijnnsrxp.supabase.co").rstrip("/")
SUPABASE_KEY = os.environ.get("SUPABASE_KEY", os.environ.get("SUPABASE_ANON_KEY", "sb_publishable_F_EFlJuUQy5JR1I2e30iKA_9rclPGxL"))

STUDENT_UUID = os.environ.get("EVENTLANE_STUDENT_UUID", "00000000-0000-0000-0000-000000000001")
ADMIN_UUID = os.environ.get("EVENTLANE_ADMIN_UUID", "00000000-0000-0000-0000-000000000002")
