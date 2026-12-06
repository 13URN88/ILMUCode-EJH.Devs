"""FastAPI entry point. Business rules live in the service classes."""
import json
import os
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import quote, unquote

import httpx
from fastapi import FastAPI, Form, Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles

from .auth import Accounts, COOKIE, LIFETIME
from .core import BASE, CATALOG, AppError, Database, require
from .services.community import Profiles, Teams
from .services.events import Events, Participation
from .services.files import Files
from .services.state import Dashboard


# The frontend's existing operation names are the API contract.
OPERATIONS = {
    Profiles: {"profile": "edit", "profile-photo": "change_photo", "theme": "theme", "message": "message", "read": "read"},
    Events: {"post": "post", "decision": "decision", "delete-event": "delete"},
    Participation: {"track": "track", "register": "register", "untrack": "untrack", "validate": "validate",
                    "attendance": "record", "achievement": "record"},
    Teams: {"host": "host", **dict.fromkeys(("join", "approve", "reject", "leave"), "membership")},
}
HANDLERS = {op: (cls, getattr(cls, method)) for cls, actions in OPERATIONS.items() for op, method in actions.items()}


def check_origin(request):
    origin = request.headers.get("origin", "")
    expected = os.getenv("EVENTUALLY_ORIGIN") or str(request.base_url).rstrip("/")
    require(origin == expected.rstrip("/"), "Invalid request origin.", 403)


def secure_cookie(request):
    return (os.getenv("EVENTUALLY_ORIGIN") or str(request.base_url)).startswith("https://")


def email_reviewer(recipient):
    key, sender, origin = (os.getenv(k) for k in ("RESEND_API_KEY","MAIL_FROM","EVENTUALLY_ORIGIN"))
    if not (key and sender and origin):
        return
    try:
        result = httpx.post("https://api.resend.com/emails", timeout=8, headers={"Authorization":f"Bearer {key}"},
                            json={"from":sender,"to":[recipient],"subject":"Eventually. · Achievement awaiting validation",
                                  "text":f"Open My Events → Validate achievements at {origin} to review the certificate."})
        result.raise_for_status()
    except httpx.HTTPError:
        return "Submitted. The verification email could not be delivered."


def create_app(folder: Path | None = None):
    store = Database(folder)

    @asynccontextmanager
    async def lifespan(_app):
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
        return Accounts(db).current(request.cookies.get(COOKIE,""))

    @app.get("/")
    def landing(request: Request):
        with store.transaction() as db:
            try:
                actor(db,request)
            except AppError:
                return RedirectResponse("/login",303)
        return FileResponse(BASE / "templates/landing.html")

    @app.get("/catalog.js")
    def catalog():
        script = "\n".join(f"const {k}={json.dumps(v)};" for k,v in CATALOG.items())
        return Response(script,media_type="application/javascript")

    @app.get("/login")
    def login_form():
        return FileResponse(BASE / "templates/login.html")

    @app.post("/login")
    def login(request: Request, usertag: str = Form(), password: str = Form()):
        check_origin(request)
        with store.transaction(write=True) as db:
            try:
                token = Accounts(db).login(usertag,password)
            except AppError:
                html = (BASE / "templates/login.html").read_text().replace("<!-- error -->","Invalid usertag or password.")
                return HTMLResponse(html,401)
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
            Accounts(db).logout(request.cookies.get(COOKIE,""))
        response = RedirectResponse("/login",303)
        response.delete_cookie(COOKIE)
        return response

    @app.get("/api/state")
    def state(request: Request):
        with store.transaction() as db:
            return Dashboard(db,actor(db,request)).snapshot()

    @app.post("/api/action")
    def action(request: Request, payload: dict):
        check_origin(request)
        op = payload.get("op")
        require(isinstance(op,str) and op in HANDLERS,"Unknown action.")
        require(all(isinstance(v,(str,int,float)) for v in payload.values()), "Invalid form values.")
        recipient = None
        with store.transaction(write=True) as db:
            current = actor(db,request)
            cls,method = HANDLERS[op]
            service = cls(db,current)
            try:
                result = method(service,payload) or {"ok":True}
            except (KeyError,ValueError,TypeError,AttributeError,OverflowError) as err:
                raise AppError("Check the form fields and try again.") from err
            if op == "achievement":
                recipient = service.one("SELECT u.email FROM users u JOIN events e ON e.created_by=u.id WHERE e.id=?",
                                        payload["id"])["email"]
        if recipient:
            warning = email_reviewer(recipient)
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
            return Files(db,actor(db,request)).store(kind,mime,name,bytes(body))

    @app.get("/api/file/{key}")
    def download(key: str, request: Request, inline: bool = False):
        with store.transaction() as db:
            meta,body = Files(db,actor(db,request)).get(key)
        mode = "inline" if (meta["kind"] in {"qr","avatar"} or (inline and meta["mime"] == "application/pdf")) else "attachment"
        return Response(body,media_type=meta["mime"],headers={
            "Content-Disposition":f"{mode}; filename*=UTF-8''{quote(meta['name'],safe='')}"})

    return app


app = create_app()
