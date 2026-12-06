# Eventually. — Python source edition

This standalone FastAPI application ports the deployed Eventually. revision of Eventlane Campus Teams v4 (source commit `9c60af732e79129d0d2f44f7e6645070d5e3e82b`). It includes the campus map, Discover filters, event details, calendar, external registration, participation history, certificates, teams, host messaging, notifications, public profiles and admin review.

## Where to edit the landing page

**Open `eventually/templates/landing.html`.** The landing page is the Discover screen shown immediately after sign-in. This single file contains its HTML, CSS, dark/light colours, header, navigation shell, event card template, campus preview and Discover filter presentation.

Search for **DISCOVER HERO** to edit the main headline and description, **DISCOVER TOOLBAR** to rearrange buttons, **CAMPUS MAP** to change the panel layout, or **EVENT DIRECTORY** for the event list and cards. The styles near the top include shared site controls. For a Discover-only change, style its specific classes or data attributes. Keep element IDs, data attributes and script order when changing presentation; they connect the controls to their actions. Save the file and refresh your browser. The separate sign-in screen lives in `templates/login.html`.

Map drawing and geographic polygons are separate from the page design. They are in `static/map.js` and `static/geography.js`. Other screens and API calls are in `static/app.js`. The browser still uses JavaScript for interactive controls.

## Run locally

Use Python 3.12. Open a terminal **inside the extracted folder that contains this README**.

    python -m venv .venv

Activate with `.venv\Scripts\activate.bat` in Windows Command Prompt, `.\.venv\Scripts\Activate.ps1` in PowerShell, or `source .venv/bin/activate` on macOS/Linux. Then run:

    python -m pip install -r requirements.txt
    python -m eventually create-user nadiah --role admin --name "Nadiah" --email nadiah@example.test
    python -m eventually create-user student1 --name "Student One" --email student1@example.test
    python -m uvicorn eventually.api:app --reload

Replace the example names and addresses as appropriate. The creation commands prompt for a password privately. Open **http://127.0.0.1:8000** and sign in using one of the usertags you created. To test team requests between users, sign in with another account in a separate browser profile or a private window. Admin tools appear only for accounts provisioned with the admin role.

## Project structure

| Path | Responsibility |
|---|---|
| eventually/api.py | FastAPI entry point, HTTP endpoints and action routing |
| eventually/auth.py | Password hashing, sign-in sessions, roles and sign-out |
| eventually/core.py | Database initialization, transactions, account type and shared helpers |
| eventually/services/events.py | Event proposals, moderation, attendance and achievement verification |
| eventually/services/community.py | Teams, memberships, requests, profiles, inboxes and themes |
| eventually/services/files.py | Upload limits, bytes, file metadata and access rules |
| eventually/services/state.py | Builds the account-specific data used by the frontend |
| eventually/resources/ | SQLite schema, campus directory and fictional seed records |
| eventually/templates/landing.html | Editable Discover landing page and site shell |
| tests/test_workflows.py | Integration tests with independent admin, host and student sessions |

## Storage and hosting differences

The live ChatGPT Site uses Cloudflare D1, R2 and hosted ChatGPT sign-in. This revision has no live Supabase connection. This Python edition uses its own SQLite database for records **and uploaded file bytes**, and application accounts for sign-in. It ships with fictional records only. Your live users, files, events and passwords are not exported. Edits here do not publish to the live site.

The database is created on first launch (or first account creation) at `var/eventually.sqlite3`. Sample dates are anchored to that first day in Malaysia and then remain fixed. Set `EVENTUALLY_DATA` before account creation and server startup to change the storage directory. Keep this directory on a persistent disk. Stop the process before making a file-level backup of the whole directory. A deployment across several independently stored instances would need shared storage.

For a hosted Python deployment, use a persistent-disk ASGI host, HTTPS and the same FastAPI entry point. Set `EVENTUALLY_ORIGIN` to the external HTTPS origin so cookie security and form-origin checks use the public address. Optional organiser verification email uses `RESEND_API_KEY`, `MAIL_FROM` (verified sender) and `EVENTUALLY_ORIGIN`. Supply secrets through the environment. With email unconfigured, the in-app organiser queue and notifications work. Saving an event adds it to My Events. After registering on the external form, students can confirm registration in Eventually. The organizer list shows these self-reported registrations. The app does not receive responses from external forms. A versioned SQLite migration adds the registration timestamp to existing databases. The sample events intentionally have no real sign-up links.

## Run the checks

    python -m unittest discover -s tests -v

Tests use fresh temporary databases and exercise role boundaries, persistence between clients, uploads, team capacity and approvals, messages, proposal approval, attendance and certificate verification. Email delivery is optional and requires a configured sender.
