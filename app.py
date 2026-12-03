from contextlib import asynccontextmanager

import uvicorn
from fastapi import FastAPI, Request, Response
from fastapi.staticfiles import StaticFiles

from services import CatalogueService, ProposalService, SessionService, StudentService
import json
from store import CATALOGUE, ROOT, EventStore


def create_app(database_path=None):
    store = EventStore(database_path)
    sessions = SessionService(store)
    catalogue = CatalogueService(store, sessions)
    proposals = ProposalService(store, sessions)
    students = StudentService(store, sessions)

    @asynccontextmanager
    async def lifespan(app):
        store.initialize()
        yield

    app = FastAPI(title="Eventlane demo", lifespan=lifespan)

    @app.middleware("http")
    async def protect_changes(request, call_next):
        if (
            request.method == "POST"
            and request.headers.get("x-eventlane-request") != "1"
        ):
            return Response(status_code=403)
        result = await call_next(request)
        if request.url.path.startswith("/api/"):
            result.headers["Cache-Control"] = "no-store"
            result.headers["X-Content-Type-Options"] = "nosniff"
        return result

    app.post("/api/session/{role}")(sessions.session)
    app.get("/api/state")(catalogue.state)
    app.post("/api/proposals")(proposals.submit)
    app.get("/api/proposals/{eid}/attachment")(proposals.download)
    app.post("/api/proposals/{eid}/review")(proposals.review)
    app.post("/api/student/{action}")(students.student_action)

    @app.get("/api/directory.js")
    def directory_script():
        values = ("campuses", "categories", "teammates")
        script = "\n".join(
            f"const {key} = {json.dumps(CATALOGUE[key])};" for key in values
        )
        return Response(script, media_type="application/javascript")

    app.mount("/", StaticFiles(directory=ROOT / "static", html=True), name="website")
    return app


app = create_app()

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8000)
