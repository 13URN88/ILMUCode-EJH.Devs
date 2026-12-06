"""Small PostgREST, Auth, and Storage client using only the user's access token."""
from __future__ import annotations

import os
from urllib.parse import quote

import httpx

from .core import AppError


class Supabase:
    def __init__(self, access_token: str = ""):
        self.url = (os.getenv("SUPABASE_URL") or "").rstrip("/")
        self.key = os.getenv("SUPABASE_ANON_KEY") or os.getenv("SUPABASE_PUBLISHABLE_KEY") or ""
        self.access_token = access_token
        if not self.url or not self.key:
            raise AppError("Supabase is not configured. Set SUPABASE_URL and SUPABASE_ANON_KEY.", 503)
        self.client = httpx.Client(timeout=20)

    def close(self):
        self.client.close()

    def _request(self, path, method="GET", *, params=None, body=None, headers=None,
                 token=None, raw=False, content=None):
        request_headers = {"apikey": self.key}
        bearer_token = token or self.access_token
        if not bearer_token and not self.key.startswith("sb_publishable_"):
            bearer_token = self.key
        if bearer_token:
            request_headers["Authorization"] = "Bearer " + bearer_token
        if headers:
            request_headers.update(headers)
        try:
            response = self.client.request(
                method, self.url + path, params=params, json=body, content=content,
                headers=request_headers, timeout=20,
            )
        except httpx.HTTPError as error:
            raise AppError("Could not connect to Supabase. Check the project URL and network, then retry.", 503) from error
        if not response.is_success:
            try:
                payload = response.json()
            except ValueError:
                payload = {}
            message = payload.get("message") or payload.get("msg") or payload.get("error_description") or payload.get("error")
            if response.status_code >= 500:
                message = "Supabase could not complete the request. Try again in a moment."
            raise AppError(message or "Supabase request failed.", response.status_code if response.status_code in {401, 403, 404, 409, 422} else 400)
        if raw:
            return response
        if not response.content:
            return None
        try:
            return response.json()
        except ValueError:
            return response.text

    def auth_password(self, email, password):
        return self._request("/auth/v1/token?grant_type=password", "POST",
                             body={"email": email, "password": password}, token="")

    def auth_signup(self, email, password, name, redirect_to=""):
        return self._request("/auth/v1/signup", "POST",
                             params={"redirect_to": redirect_to} if redirect_to else None,
                             body={"email": email, "password": password,
                                   "data": {"display_name": name}}, token="")

    def auth_user(self):
        return self._request("/auth/v1/user", token=self.access_token)

    def auth_refresh(self, refresh_token):
        return self._request("/auth/v1/token?grant_type=refresh_token", "POST",
                             body={"refresh_token": refresh_token}, token="")

    def auth_logout(self):
        return self._request("/auth/v1/logout", "POST", token=self.access_token)

    def select(self, table, **query):
        return self._request("/rest/v1/" + table, params={"select": "*", **query}) or []

    def insert(self, table, values, ignore_duplicates=False):
        prefer = "resolution=ignore-duplicates,return=representation" if ignore_duplicates else "return=representation"
        return self._request("/rest/v1/" + table, "POST", body=values,
                             headers={"Prefer": prefer}) or []

    def update(self, table, filters, values):
        return self._request("/rest/v1/" + table, "PATCH", params=filters, body=values,
                             headers={"Prefer": "return=representation"}) or []

    def delete(self, table, filters):
        return self._request("/rest/v1/" + table, "DELETE", params=filters,
                             headers={"Prefer": "return=representation"}) or []

    def rpc(self, function, args=None):
        return self._request("/rest/v1/rpc/" + function, "POST", body=args or {})

    def storage_upload(self, path, mime, content):
        quoted = quote(path, safe="/")
        return self._request("/storage/v1/object/eventually-private/" + quoted, "POST",
                             content=content,
                             headers={"Content-Type": mime, "x-upsert": "false"}, raw=True)

    def storage_download(self, path):
        quoted = quote(path, safe="/")
        return self._request("/storage/v1/object/eventually-private/" + quoted,
                             headers={"Accept": "application/octet-stream"}, raw=True)
