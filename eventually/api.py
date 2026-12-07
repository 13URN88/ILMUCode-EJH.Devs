"""FastAPI entry point. Business rules live in the service classes."""
import json
import logging
import os
import re
import secrets
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import quote, unquote
from uuid import UUID
from html import escape as html_escape

import httpx
from fastapi import FastAPI, Form, Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles
from psycopg import Error as PostgresError

from .auth import Accounts, COOKIE, LIFETIME, PROPOSAL_SESSION_GRACE
from .core import BASE, CATALOG, AppError, Database, require
from .services.community import Profiles, Teams
from .services.events import Events, Participation
from .services.files import Files
from .services.state import Dashboard
from .supabase_backend import (
    SUPABASE_OPERATIONS, SupabaseAccounts, SupabaseDashboard, SupabaseDatabase, SupabaseFiles,
)


logger = logging.getLogger(__name__)

# The frontend's existing operation names are the API contract.
OPERATIONS = {
    Profiles: {"profile": "edit", "profile-photo": "change_photo", "delete-user": "delete",
               "theme": "theme", "message": "message", "message-organiser": "message_organiser", "read": "read"},
    Events: {"post": "post", "decision": "decision", "delete-event": "delete"},
    Participation: {"track": "track", "register": "register", "untrack": "untrack", "validate": "validate",
                    "attendance": "record", "achievement": "record"},
    Teams: {"host": "host", **dict.fromkeys(("join", "approve", "reject", "leave"), "membership")},
}
HANDLERS = {op: (cls, getattr(cls, method)) for cls, actions in OPERATIONS.items() for op, method in actions.items()}


def app_origin(request):
    return (os.getenv("EVENTUALLY_ORIGIN") or str(request.base_url)).rstrip("/")


def check_origin(request):
    require(request.headers.get("origin", "") == app_origin(request), "Invalid request origin.", 403)


def secure_cookie(request):
    return (os.getenv("EVENTUALLY_ORIGIN") or str(request.base_url)).startswith("https://")


def supabase_sign_in(email, password, url, key):
    require(email.strip() and "@" in email, "Invalid email or password.", 401)
    require(len(password) <= 256, "Invalid email or password.", 401)
    require(url.startswith("https://"), "Supabase Auth requires an HTTPS project URL.", 503)
    try:
        response = httpx.post(
            url.rstrip("/") + "/auth/v1/token",
            params={"grant_type": "password"},
            headers={"apikey": key},
            json={"email": email.strip(), "password": password},
            timeout=10,
        )
    except httpx.HTTPError as exc:
        raise AppError("Supabase Auth is unavailable. Try again shortly.", 503) from exc
    if response.status_code == 429:
        raise AppError("Too many sign-in attempts. Wait a moment and try again.", 429)
    if response.status_code in {400, 401, 403}:
        raise AppError("Invalid email or password, or the Supabase email is not confirmed.", 401)
    if not response.is_success:
        raise AppError("Supabase Auth is unavailable. Try again shortly.", 503)
    try:
        authenticated_user = response.json()["user"]
        authenticated_email = authenticated_user["email"]
        authenticated_user_id = authenticated_user["id"]
    except (ValueError, KeyError, TypeError):
        raise AppError("Supabase Auth returned an invalid response.", 503) from None
    require(isinstance(authenticated_email, str) and authenticated_email.strip(),
            "Supabase Auth did not return an email address.", 503)
    require(isinstance(authenticated_user_id, str) and authenticated_user_id.strip(),
            "Supabase Auth did not return a user ID.", 503)
    return authenticated_email, authenticated_user_id


def supabase_sign_up(name, email, password, confirmation, url, key):
    name, email = name.strip(), email.strip()
    require(name and len(name) <= 90, "Enter a name of up to 90 characters.")
    require(email and "@" in email and len(email) <= 254, "Enter a valid email address.")
    require(10 <= len(password) <= 256, "Use a password between 10 and 256 characters.")
    require(password == confirmation, "The passwords do not match.")
    require(url.startswith("https://"), "Supabase Auth requires an HTTPS project URL.", 503)
    try:
        response = httpx.post(
            url.rstrip("/") + "/auth/v1/signup",
            headers={"apikey": key},
            json={"email": email, "password": password, "data": {"display_name": name}},
            timeout=10,
        )
    except httpx.HTTPError as exc:
        raise AppError("Supabase Auth is unavailable. Try again shortly.", 503) from exc
    if response.status_code == 429:
        raise AppError("Too many sign-up attempts. Wait a moment and try again.", 429)
    if not response.is_success:
        raise AppError("Could not create the account. Check the details and Supabase sign-up settings.", 400)
    try:
        payload = response.json()
        user = payload["user"]
        auth_email, auth_user_id = user["email"], user["id"]
        identities = user.get("identities")
        has_session = bool(payload.get("session"))
    except (ValueError, KeyError, TypeError):
        raise AppError("Supabase Auth returned an invalid response.", 503) from None
    require(isinstance(auth_email, str) and auth_email.strip() and
            isinstance(auth_user_id, str) and auth_user_id.strip(),
            "Supabase Auth returned an incomplete account.", 503)
    if identities == []:
        return None, None, False
    require((isinstance(identities, list) and bool(identities)) or has_session,
            "Supabase Auth returned an invalid response.", 503)
    return auth_email, auth_user_id, True


def login_page(message="", mode="signin", error=""):
    page = (BASE / "templates/login.html").read_text(encoding="utf-8")
    page = page.replace("<!-- notice -->", html_escape(message))
    page = page.replace(f"<!-- {mode}-error -->", html_escape(error))
    if mode != "signin":
        page = page.replace('id="signin" class="form active"', 'id="signin" class="form"')
        page = page.replace(f'id="{mode}" class="form"', f'id="{mode}" class="form active"')
    return page


def request_password_reset(email, callback, url, key):
    email = email.strip()
    require("@" in email and len(email) <= 254, "Enter a valid email address.")
    require(url.startswith("https://"), "Password recovery is currently unavailable.", 503)
    try:
        result = httpx.post(url.rstrip("/") + "/auth/v1/recover", params={"redirect_to": callback},
                            headers={"apikey": key}, json={"email": email}, timeout=10)
    except httpx.HTTPError:
        logger.warning("Could not reach Supabase Auth to request password recovery.")
    else:
        if not result.is_success:
            logger.warning("Supabase Auth returned HTTP %s while requesting password recovery.", result.status_code)
    # Use the same response for every address, including provider delivery failures.
    return "If an account is registered with that email, check your inbox for a password reset link."


def update_recovered_password(token, password, confirmation, url, key):
    expired = "This reset link is invalid or expired. Request a new link."
    require(len(token) <= 4096 and re.fullmatch(r"[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+", token),
            expired, 401)
    require(10 <= len(password) <= 256, "Use a password between 10 and 256 characters.")
    require(password == confirmation, "The passwords do not match.")
    require(url.startswith("https://"), "Password recovery is currently unavailable.", 503)
    try:
        result = httpx.put(url.rstrip("/") + "/auth/v1/user",
                           headers={"apikey": key, "Authorization": f"Bearer {token}"},
                           json={"password": password}, timeout=10)
    except httpx.HTTPError as exc:
        raise AppError("Password recovery is temporarily unavailable. Try again shortly.", 503) from exc
    require(result.status_code not in {401, 403}, expired, 401)
    require(result.status_code != 429, "Too many attempts. Wait a moment and try again.", 429)
    require(result.status_code < 500, "Password recovery is temporarily unavailable. Try again shortly.", 503)
    require(result.is_success, "Choose a different password that meets the password requirements.")
    try:
        return UUID(result.json()["id"])
    except (ValueError, KeyError, AttributeError, TypeError):
        logger.error("Supabase Auth updated a password without returning a usable user ID.")
        return None


def send_email(recipient, subject, text):
    key, sender = (os.getenv(k) for k in ("RESEND_API_KEY", "MAIL_FROM"))
    if not (key and sender and recipient):
        return
    try:
        result = httpx.post("https://api.resend.com/emails", timeout=8, headers={"Authorization":f"Bearer {key}"},
                            json={"from":sender,"to":[recipient],"subject":subject,"text":text})
        result.raise_for_status()
    except httpx.HTTPError:
        return False
    return True


def email_reviewer(recipient):
    origin = os.getenv("EVENTUALLY_ORIGIN")
    if origin and send_email(recipient, "Eventually. · Achievement awaiting validation",
                             f"Open My Events → Validate achievements at {origin} to review the certificate.") is False:
        return "Submitted. The verification email could not be delivered."


def email_organiser(recipient, title):
    origin = os.getenv("EVENTUALLY_ORIGIN", "").rstrip("/")
    text = f'A student sent you a message about "{title}". Open Notifications → Inbox in Eventually to read it and reply.'
    if origin:
        text += f"\n\n{origin}"
    if send_email(recipient, "Eventually. · New message about your event", text) is not True:
        return "Message sent in the app. The email notification could not be delivered."


def create_app(folder: Path | None = None):
    supabase_mode = folder is None
    store = SupabaseDatabase() if supabase_mode else Database(folder)
    supabase_url = os.getenv("SUPABASE_URL", "").strip()
    supabase_key = (os.getenv("SUPABASE_PUBLISHABLE_KEY") or os.getenv("SUPABASE_ANON_KEY") or "").strip()
    supabase_auth_enabled = supabase_mode and bool(supabase_url and supabase_key and store.database_url)
    supabase_auth_incomplete = supabase_mode and not supabase_auth_enabled

    @asynccontextmanager
    async def lifespan(_app):
        if not supabase_mode:
            store.initialize()
        yield

    app = FastAPI(title="Eventually.", lifespan=lifespan)
    app.mount("/static", StaticFiles(directory=BASE / "static"), name="static")

    @app.exception_handler(AppError)
    async def app_error(request, exc):
        return JSONResponse({"error":exc.message}, status_code=exc.status)

    @app.middleware("http")
    async def response_headers(request, call_next):
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        if not request.url.path.startswith("/static/"):
            response.headers["Cache-Control"] = "private, no-store"
        return response

    def actor(db,request):
        account = SupabaseAccounts(db) if supabase_mode else Accounts(db)
        return account.current(request.cookies.get(COOKIE,""))

    @app.get("/")
    def landing(request: Request):
        if not request.cookies.get(COOKIE):
            return RedirectResponse("/login", 303)
        with store.transaction() as db:
            try:
                actor(db,request)
            except AppError:
                return RedirectResponse("/login",303)
        return FileResponse(BASE / "templates/landing.html")

    @app.get("/catalog.js")
    def catalog():
        source = store.catalog() if supabase_mode else CATALOG
        if supabase_mode:
            source["colors"] = CATALOG["colors"]
        script = "\n".join(f"const {k}={json.dumps(v)};" for k,v in source.items())
        return Response(script,media_type="application/javascript")

    @app.get("/login")
    def login_form(reset: str = ""):
        message = ""
        if reset in {"complete", "sessions"}:
            message = "Password updated. Sign in with your new password."
        if reset == "sessions":
            message += " We could not confirm that your other Eventually sessions were signed out."
        return HTMLResponse(login_page(message))

    @app.get("/forgot-password")
    def forgot_password_form():
        return HTMLResponse(login_page(mode="forgot"))

    @app.post("/forgot-password")
    def forgot_password(request: Request, email: str = Form(default="")):
        check_origin(request)
        try:
            require(supabase_auth_enabled, "Password recovery is currently unavailable.", 503)
            message = request_password_reset(email, app_origin(request) + "/reset-password", supabase_url, supabase_key)
        except AppError as exc:
            return HTMLResponse(login_page(mode="forgot", error=exc.message), status_code=exc.status)
        return HTMLResponse(login_page(message, mode="forgot"))

    @app.get("/reset-password")
    def reset_password_form():
        return HTMLResponse(login_page(mode="reset"), headers={
            "Referrer-Policy": "no-referrer",
            "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'self'; "
                                       "connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
        })

    @app.post("/reset-password")
    def reset_password(request: Request, password: str = Form(default=""), confirm_password: str = Form(default="")):
        check_origin(request)
        require(supabase_auth_enabled, "Password recovery is currently unavailable.", 503)
        scheme, _, token = request.headers.get("authorization", "").partition(" ")
        user_id = update_recovered_password(token if scheme.lower() == "bearer" else "",
                                            password, confirm_password, supabase_url, supabase_key)
        sessions_revoked = False
        if user_id is not None:
            try:
                with store.transaction(write=True) as db:
                    SupabaseAccounts(db).revoke_sessions(user_id)
                sessions_revoked = True
            except (AppError, PostgresError):
                logger.warning("Could not revoke Eventually sessions after a password reset.")
        response = JSONResponse({"sessions_revoked": sessions_revoked})
        response.delete_cookie(COOKIE)
        return response

    @app.post("/signup")
    def signup(request: Request, name: str = Form(), email: str = Form(), password: str = Form(),
               confirm_password: str = Form()):
        check_origin(request)
        try:
            if supabase_auth_incomplete:
                raise AppError("Configure DATABASE_URL, SUPABASE_URL, and SUPABASE_PUBLISHABLE_KEY to enable sign-in.", 503)
            if supabase_auth_enabled:
                auth_email, auth_user_id, created = supabase_sign_up(
                    name, email, password, confirm_password, supabase_url, supabase_key
                )
                if created:
                    with store.transaction(write=True) as db:
                        SupabaseAccounts(db).ensure_profile(auth_user_id, name=name)
                message = ("Account created. Check your email to confirm it before signing in."
                           if created else "If that email can be registered, Supabase will send confirmation instructions.")
            else:
                name, email = name.strip(), email.strip()
                require(name and len(name) <= 90, "Enter a name of up to 90 characters.")
                require(email and "@" in email and len(email) <= 254, "Enter a valid email address.")
                require(10 <= len(password) <= 256, "Use a password between 10 and 256 characters.")
                require(password == confirm_password, "The passwords do not match.")
                with store.transaction(write=True) as db:
                    Accounts(db).create("local-" + secrets.token_hex(16), name, email, "student", password)
                message = "Account created. You can sign in with your email and password."
        except AppError as exc:
            return HTMLResponse(login_page(mode="signup", error=exc.message), exc.status)
        return HTMLResponse(login_page(message))

    @app.post("/login")
    def login(request: Request, email: str = Form(default=""), usertag: str = Form(default=""), password: str = Form()):
        check_origin(request)
        try:
            if supabase_auth_incomplete:
                raise AppError("Configure DATABASE_URL, SUPABASE_URL, and SUPABASE_PUBLISHABLE_KEY to sign in.", 503)
            if supabase_auth_enabled:
                authenticated_email, authenticated_user_id = supabase_sign_in(email, password, supabase_url, supabase_key)
                with store.transaction(write=True) as db:
                    token = SupabaseAccounts(db).login_supabase_user(authenticated_email, authenticated_user_id)
            else:
                with store.transaction(write=True) as db:
                    accounts = Accounts(db)
                    if email.strip():
                        token = accounts.login_email(email, password)
                    else:
                        token = accounts.login(usertag, password)
        except AppError as exc:
            return HTMLResponse(login_page(error=exc.message), exc.status)
        response = RedirectResponse("/",303)
        response.set_cookie(COOKIE,token,max_age=LIFETIME,httponly=True,secure=secure_cookie(request),samesite="lax")
        return response

    @app.get("/logout")
    def confirm_logout():
        return HTMLResponse('<title>Sign out · Eventually.</title><form method="post">'
                            '<button>Sign out of Eventually.</button> <a href="/">Cancel</a></form>')

    @app.post("/logout")
    def logout(request: Request):
        check_origin(request)
        with store.transaction(write=True) as db:
            accounts = SupabaseAccounts(db) if supabase_mode else Accounts(db)
            accounts.logout(request.cookies.get(COOKIE,""))
        response = RedirectResponse("/login",303)
        response.delete_cookie(COOKIE)
        return response

    @app.get("/api/state")
    def state(request: Request):
        with store.transaction() as db:
            service = SupabaseDashboard if supabase_mode else Dashboard
            return service(db,actor(db,request)).snapshot()

    @app.post("/api/session/event-proposal")
    def proposal_session(request: Request, payload: dict):
        check_origin(request)
        token = request.cookies.get(COOKIE)
        require(token, "Sign in to continue.", 401)
        user_id = payload.get("user_id")
        require(isinstance(user_id, str) and user_id, "Sign in to continue.", 401)
        with store.transaction(write=True) as db:
            accounts = SupabaseAccounts(db) if supabase_mode else Accounts(db)
            remaining = accounts.extend_proposal_session(token, user_id)
        response = JSONResponse({"seconds_remaining": remaining, "warning_seconds": PROPOSAL_SESSION_GRACE})
        response.set_cookie(COOKIE, token, max_age=remaining, httponly=True, secure=secure_cookie(request), samesite="lax")
        return response

    @app.post("/api/action")
    def action(request: Request, payload: dict):
        check_origin(request)
        op = payload.get("op")
        handlers = SUPABASE_OPERATIONS if supabase_mode else HANDLERS
        require(isinstance(op,str) and op in handlers,"Unknown action.")
        require(all(isinstance(v,(str,int,float)) for v in payload.values()), "Invalid form values.")
        recipient = None
        with store.transaction(write=True) as db:
            current = actor(db,request)
            handler = handlers[op]
            cls, method = handler
            if supabase_mode:
                method = getattr(cls, method)
            service = cls(db,current)
            try:
                result = method(service,payload) or {"ok":True}
            except (KeyError,ValueError,TypeError,AttributeError,OverflowError) as err:
                raise AppError("Check the form fields and try again.") from err
            if op == "achievement":
                if supabase_mode:
                    recipient = store.owner_email(payload["id"])
                else:
                    recipient = service.one("SELECT u.email FROM users u JOIN events e ON e.created_by=u.id WHERE e.id=?",
                                            payload["id"])["email"]
        if recipient:
            warning = email_reviewer(recipient)
            if warning:
                result["warning"] = warning
        if op == "message-organiser":
            warning = email_organiser(*result.pop("email_notice"))
            if warning:
                result["warning"] = warning
        return result

    @app.post("/api/upload")
    async def upload(request: Request, kind: str):
        check_origin(request)
        with store.transaction() as db:
            actor(db,request)
        mime = request.headers.get("content-type","")
        limit = Files.limit(kind,mime)
        body = bytearray()
        async for chunk in request.stream():
            require(len(body)+len(chunk) <= limit,"File too large.",413)
            body.extend(chunk)
        name = unquote(request.headers.get("x-file-name","attachment"))
        with store.transaction(write=True) as db:
            service = SupabaseFiles if supabase_mode else Files
            return service(db,actor(db,request)).store(kind,mime,name,bytes(body))

    @app.get("/api/file/{key}")
    def download(key: str, request: Request, inline: bool = False):
        with store.transaction() as db:
            file_service = SupabaseFiles if supabase_mode else Files
            item = file_service(db,actor(db,request)).get(key)
            if supabase_mode:
                meta, body = item, item["body"]
            else:
                meta, body = item
        mode = "inline" if (meta["kind"] in {"qr","avatar"} or (inline and meta["mime"] == "application/pdf")) else "attachment"
        return Response(body,media_type=meta["mime"],headers={
            "Content-Disposition":f"{mode}; filename*=UTF-8''{quote(meta['name'],safe='')}"})

    return app


app = create_app()
