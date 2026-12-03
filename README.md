# Eventlane — Python OOP prototype

Use Python 3.11 or newer. From the directory containing run.py:

    python -m pip install -r requirements.txt
    python run.py

Open http://127.0.0.1:8000. Discover is the start page. Choose a demo student to join or host an event team. The Python server must be running when using the website.

## Maintenance guide

| Change | File |
| --- | --- |
| Team capacity, hosting, membership and requests | eventlane/teams.py |
| Event registration, waitlists and cancellations | eventlane/registration.py |
| HTTP endpoints and static file serving | eventlane/api.py |
| Requests from the web interface | eventlane/web/api-client.js |
| Team screens | eventlane/web/teams.js |
| Map and campus previews | eventlane/web/map.js and campus-hover-preview.js |
| Calendar, profile, proposals, review and navigation | eventlane/web/app.js |
| Demo universities and events | eventlane/web/data.js |

The FastAPI endpoints calculate changes using the browser's demo workspace. Membership and registration rules run in Python. HTML, CSS and JavaScript render the interface. The browser stores demo records and uploaded proposal files. Student and administrator sign-in are simulated. Other demo workflows, including proposal review and E-Navigator, run in JavaScript. Run the domain tests with python -m unittest discover -s tests.
