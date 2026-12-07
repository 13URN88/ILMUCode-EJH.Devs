import os
import unittest
from unittest.mock import patch

import psycopg
from fastapi.testclient import TestClient

from eventually.api import create_app


class VercelStartupTests(unittest.TestCase):
    def test_public_routes_load_without_database_configuration(self):
        with patch.dict(os.environ, {"DATABASE_URL": ""}), TestClient(create_app()) as client:
            response = client.get("/", follow_redirects=False)
            self.assertEqual(response.status_code, 303)
            self.assertEqual(response.headers["location"], "/login")
            self.assertEqual(client.get("/login").status_code, 200)
            self.assertEqual(client.get("/static/motion.css").status_code, 200)
            with self.assertLogs("eventually.supabase_backend", level="ERROR"):
                self.assertEqual(client.get("/api/state").status_code, 503)

    def test_database_connection_failure_returns_503(self):
        with (
            patch.dict(os.environ, {"DATABASE_URL": "postgresql://database.invalid/postgres"}),
            patch("psycopg.connect", side_effect=psycopg.OperationalError("Connection failed")) as connect,
            TestClient(create_app()) as client,
        ):
            self.assertEqual(client.get("/login").status_code, 200)
            connect.assert_not_called()
            with self.assertLogs("eventually.supabase_backend", level="ERROR"):
                response = client.get("/api/state")
            self.assertEqual(response.status_code, 503)
            self.assertEqual(response.json(), {"error": "The database is unavailable. Try again shortly."})
