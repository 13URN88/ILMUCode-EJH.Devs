# Eventlane Python edition

Run Eventlane locally with Python 3.11 or newer. FastAPI serves the website and SQLite stores proposals, attachments, decisions and student activity. HTML, CSS and JavaScript render the version 3 interface and interactive Malaysia map.

## Start on Windows

Extract the entire ZIP. In the folder containing app.py, run:

```powershell
py -3 -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python app.py
```

On macOS or Linux:

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python app.py
```

Open http://127.0.0.1:8000 in your browser. SQLite creates instance/eventlane.sqlite3 on first startup. To choose another database file, set EVENTLANE_DB before starting the server.

## Try the proposal workflow

1. Open Organiser portal and continue as the demo student.
2. Submit a proposal with a fictional PDF or DOCX up to 5 MB.
3. Open the same local address in a private browser window. Choose Admin review and continue as the demo administrator. Download the original kertas kerja from the list or detail view.
4. Request amendments with feedback. As the organiser, reload the original window and resubmit with the existing file or attach a replacement.
5. Approve the proposal, then publish it. Refresh Discover or Calendar in the student window and register. My events shows the registration.

This edition starts with independent demo records. Each role button signs into a shared fictional account. Use this local review setup with fictional files. University identity verification and production access management are outside this prototype.

## Where to make changes

| Class or folder | Responsibility |
| --- | --- |
| app.py | Application factory, route registration and dependency wiring |
| EventStore in store.py | SQLite transactions, demo catalogue setup and student record persistence |
| SessionService in services/sessions.py | Demo sign-in, sign-out, session cookies and role checks |
| ProposalService in services/proposals.py | Submission, file retention or replacement, download permission, review history and publication |
| CatalogueService in services/catalogue.py | Event visibility and data supplied to the signed-in interface |
| StudentService in services/students.py | Registration, waitlists, bookmarks, portfolio, invitations and roadmap milestones |
| catalogue.json | University directory, event fixtures and sample teammates |
| static/ | Browser presentation, search, calendar, simulated recommendations and interactive map |
| tests/test_workflows.py | Integration tests with independent student, admin and guest sessions |

The application factory gives each service the same EventStore instance. Tests supply a temporary database through create_app(database_path). Proposal records and attachment bytes commit together. Review transitions use a write transaction so two decisions cannot advance the same submission from stale status.

## Run tests

Using the virtual environment's Python executable, run:

```sh
python -m pip install -r requirements-dev.txt
python -m unittest discover -s tests -v
```

Map polygons are derived from Natural Earth public-domain 1:50m Admin 0 Countries data.
