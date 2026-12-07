import os
import unittest
from contextlib import nullcontext
from unittest.mock import Mock, patch
from uuid import uuid4

from fastapi.testclient import TestClient

from eventually.api import create_app


class PasswordRecoveryTests(unittest.TestCase):
    def setUp(self):
        environment = patch.dict(os.environ, {
            "DATABASE_URL": "postgresql://database.invalid/postgres",
            "SUPABASE_URL": "https://example.supabase.co",
            "SUPABASE_PUBLISHABLE_KEY": "test-publishable-key",
            "EVENTUALLY_ORIGIN": "https://eventually.test",
        })
        environment.start()
        self.addCleanup(environment.stop)
        self.client = TestClient(create_app(), base_url="https://eventually.test")
        self.addCleanup(self.client.close)
        self.origin = {"Origin": "https://eventually.test"}

    def test_forgot_password_sends_registered_email_to_supabase_without_disclosing_account(self):
        self.assertIn("Forgot password?", self.client.get("/login").text)
        with patch("eventually.api.httpx.post", return_value=Mock(status_code=200, is_success=True)) as recover:
            success = self.client.post("/forgot-password", headers=self.origin, data={"email": "student@example.test"})
            recover.assert_called_once_with(
                "https://example.supabase.co/auth/v1/recover", params={"redirect_to": "https://eventually.test/reset-password"},
                headers={"apikey": "test-publishable-key"}, json={"email": "student@example.test"}, timeout=10,
            )
            recover.return_value = Mock(status_code=429, is_success=False)
            with self.assertLogs("eventually.api", level="WARNING"):
                limited = self.client.post("/forgot-password", headers=self.origin, data={"email": "student@example.test"})
            self.assertEqual(success.text, limited.text)
            self.assertEqual(limited.status_code, 200)

    def test_password_update_requires_recovery_token_and_revokes_eventually_sessions(self):
        user_id = uuid4()
        headers = {**self.origin, "Authorization": "Bearer header.payload.signature"}
        form = {"password": "A fresh password 2026", "confirm_password": "A fresh password 2026"}
        db = Mock()
        with patch("eventually.api.httpx.put") as update, \
             patch("eventually.supabase_backend.SupabaseDatabase.transaction", return_value=nullcontext(db)) as transaction:
            update.return_value = Mock(status_code=200, is_success=True, json=Mock(return_value={"id": str(user_id)}))
            missing = self.client.post("/reset-password", headers=self.origin, data=form)
            mismatched = self.client.post("/reset-password", headers=headers, data={**form, "confirm_password": "Mismatch"})
            self.assertEqual(missing.status_code, 401)
            self.assertEqual(mismatched.status_code, 400)
            update.assert_not_called()
            transaction.assert_not_called()

            response = self.client.post("/reset-password", headers=headers, data=form)
            self.assertEqual(response.json(), {"sessions_revoked": True})
            update.assert_called_once_with(
                "https://example.supabase.co/auth/v1/user",
                headers={"apikey": "test-publishable-key", "Authorization": headers["Authorization"]},
                json={"password": form["password"]}, timeout=10,
            )
            transaction.assert_called_once_with(write=True)
            self.assertEqual(db.execute.call_args.args[1], (user_id,))
