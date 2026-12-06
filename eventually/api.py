"""FastAPI shell for the Supabase Auth, PostgREST, and Storage backed site."""
import json
import os
from html import escape
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import quote, unquote

from fastapi import FastAPI, Form, Request, Response
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles

from .core import BASE, AppError, require
from .supabase import Supabase
from .supabase_app import SupabaseApplication

ACCESS_COOKIE = "eventually_access"
REFRESH_COOKIE = "eventually_refresh"


def check_origin(request):
    origin = request.headers.get("origin", "")
    expected = os.getenv("EVENTUALLY_ORIGIN") or str(request.base_url).rstrip("/")
    require(origin == expected.rstrip("/"), "Invalid request origin.", 403)


def secure_cookie(request):
    return (os.getenv("EVENTUALLY_ORIGIN") or str(request.base_url)).startswith("https://")


def write_session(response, tokens, secure):
    response.set_cookie(ACCESS_COOKIE, tokens["access_token"],
                        max_age=int(tokens.get("expires_in", 3600)), httponly=True,
                        secure=secure, samesite="lax", path="/")
    response.set_cookie(REFRESH_COOKIE, tokens["refresh_token"], max_age=60 * 60 * 24 * 60,
                        httponly=True, secure=secure, samesite="lax", path="/")


def auth_page(message="", tab="signin", status=200):
    page = (BASE / "templates/login.html").read_text()
    if tab == "signup":
        page = page.replace('id="signin" class="form active"', 'id="signin" class="form"')
        page = page.replace('id="signup" class="form"', 'id="signup" class="form active"')
    page = page.replace("<!-- signin-error -->", escape(message) if tab == "signin" else "")
    page = page.replace("<!-- signup-error -->", escape(message) if tab == "signup" else "")
    return HTMLResponse(page, status)


def signed_in(request, response):
    access = request.cookies.get(ACCESS_COOKIE, "")
    refresh = request.cookies.get(REFRESH_COOKIE, "")
    if not access and not refresh:
        raise AppError("Sign in to continue.", 401)
    client = Supabase(access)
    try:
        if access:
            try:
                user = client.auth_user()
                return client, user
            except AppError as error:
                if error.status != 401 or not refresh:
                    raise
        tokens = client.auth_refresh(refresh)
        client.close()
        client = Supabase(tokens["access_token"])
        user = client.auth_user()
        write_session(response, tokens, secure_cookie(request))
        return client, user
    except Exception:
        client.close()
        raise


def create_app():
    @asynccontextmanager
    async def lifespan(_app):
        yield

    app = FastAPI(title="Eventually.", lifespan=lifespan)
    app.mount("/static", StaticFiles(directory=BASE / "static"), name="static")

    @app.exception_handler(AppError)
    async def app_error(request, exc):
        return JSONResponse({"error": exc.message}, status_code=exc.status)

    @app.middleware("http")
    async def response_headers(request, call_next):
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        if not request.url.path.startswith("/static/"):
            response.headers["Cache-Control"] = "private, no-store"
        return response

    @app.get("/")
    def landing(request: Request):
        if not request.cookies.get(ACCESS_COOKIE) and not request.cookies.get(REFRESH_COOKIE):
            return RedirectResponse("/login", 303)
        return FileResponse(BASE / "templates/landing.html")

    @app.get("/catalog.js")
    def catalog():
        palette = json.loads((BASE / "resources/catalog.json").read_text())
        script = "const campuses=[]; let categories=[]; const colors=" + json.dumps(palette.get("colors", {})) + ";"
        return Response(script, media_type="application/javascript")

    @app.get("/login")
    def login_form():
        return auth_page()

    @app.post("/login")
    def login(request: Request, email: str = Form(), password: str = Form()):
        check_origin(request)
        try:
            client = Supabase()
        except AppError as error:
            return auth_page(error.message, "signin", error.status)
        try:
            tokens = client.auth_password(email.strip(), password)
        except AppError as error:
            return auth_page(error.message, "signin", error.status)
        finally:
            client.close()
        response = RedirectResponse("/", 303)
        write_session(response, tokens, secure_cookie(request))
        return response

    @app.post("/signup")
    def signup(request: Request, name: str = Form(), email: str = Form(), password: str = Form()):
        check_origin(request)
        if len(password) < 10:
            return auth_page("Use a password with at least 10 characters.", "signup", 400)
        try:
            client = Supabase()
        except AppError as error:
            return auth_page(error.message, "signup", error.status)
        try:
            redirect_to = (os.getenv("EVENTUALLY_ORIGIN") or str(request.base_url)).rstrip("/") + "/login"
            result = client.auth_signup(email.strip(), password, name.strip()[:90], redirect_to)
        except AppError as error:
            return auth_page(error.message, "signup", error.status)
        finally:
            client.close()
        tokens = result.get("session") if isinstance(result, dict) else None
        if not tokens and isinstance(result, dict) and result.get("access_token"):
            tokens = result
        if tokens:
            response = RedirectResponse("/", 303)
            write_session(response, tokens, secure_cookie(request))
            return response
        return auth_page("Check your email for the confirmation link, then sign in.", "signup", 200)

    @app.get("/logout")
    def confirm_logout():
        return HTMLResponse('<title>Sign out</title><form method="post">'
                            '<button>Sign out</button> <a href="/">Cancel</a></form>')

    @app.post("/logout")
    def logout(request: Request):
        check_origin(request)
        try:
            client, _user = signed_in(request, Response())
            try:
                client.auth_logout()
            except AppError:
                pass
            finally:
                client.close()
        except AppError:
            pass
        response = RedirectResponse("/login", 303)
        response.delete_cookie(ACCESS_COOKIE, path="/")
        response.delete_cookie(REFRESH_COOKIE, path="/")
        return response

    @app.get("/api/state")
    def state(request: Request, response: Response):
        client, user = signed_in(request, response)
        try:
            return SupabaseApplication(client, user).snapshot()
        finally:
            client.close()

    @app.post("/api/action")
    def action(request: Request, response: Response, payload: dict):
        check_origin(request)
        require(all(isinstance(value, (str, int, float, bool)) or value is None for value in payload.values()),
                "Invalid form values.")
        client, user = signed_in(request, response)
        try:
            return SupabaseApplication(client, user).action(payload)
        finally:
            client.close()

    @app.post("/api/upload")
    async def upload(request: Request, response: Response, kind: str):
        check_origin(request)
        client, user = signed_in(request, response)
        try:
            mime = request.headers.get("content-type", "").split(";", 1)[0].strip()
            max_size = (2 if kind in {"avatar", "qr"} else 5) * 1024 * 1024
            body = bytearray()
            async for chunk in request.stream():
                require(len(body) + len(chunk) <= max_size, "File too large.", 413)
                body.extend(chunk)
            filename = unquote(request.headers.get("x-file-name", "attachment"))
            return SupabaseApplication(client, user).upload(kind, mime, filename, bytes(body))
        finally:
            client.close()

    @app.get("/api/file/{key:path}")
    def download(key: str, request: Request, response: Response):
        client, user = signed_in(request, response)
        try:
            mime, filename, body = SupabaseApplication(client, user).download(key)
            safe_name = quote(filename, safe="")
            file_response = Response(body, media_type=mime, headers={
                "Content-Disposition": f"inline; filename*=UTF-8''{safe_name}",
                "X-Content-Type-Options": "nosniff",
            })
            file_response.raw_headers.extend(
                (name, value) for name, value in response.raw_headers if name.lower() == b"set-cookie"
            )
            return file_response
        finally:
            client.close()

    return app


app = create_app()
