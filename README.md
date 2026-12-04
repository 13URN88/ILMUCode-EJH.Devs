# Deploy Eventlane on Vercel

Extract this archive into the root of your Git repository. Import the repository in Vercel. Select the directory containing pyproject.toml and vercel.json as the Root Directory. Use the FastAPI preset and default build settings.

The supplied Supabase project URL and publishable key are configured. To switch projects, override SUPABASE_URL and SUPABASE_KEY together in Vercel. The backend expects the existing Eventlane schema and permissions. The original upload did not contain the referenced supabase_setup.sql migration.

Deploy. Open / to view the application and /api/health to test read access to the campuses table. A successful response contains ok and campuses. Redeploy after changing environment variables.

## Database

All application data — campuses, events, registrations, bookmarks, profiles,
proposals with attachments, review history, notifications, roadmaps, teammates
and invitations — lives in Supabase PostgreSQL. The browser fetches and mutates
it exclusively through the FastAPI backend; there is no hardcoded or
browser-stored demo data for these records.

Setup (once):

1. Create the tables listed in the project requirements in Supabase Studio.
2. Run `supabase_setup.sql` in the SQL Editor. It grants the publishable-key
   role access, adds permissive policies, and seeds campuses, categories, demo
   profiles and sample teammates.
3. Create a `.env` file next to run.py:

       SUPABASE_URL=https://<project>.supabase.co
       SUPABASE_KEY=<publishable key>
       EVENTLANE_STUDENT_UUID=00000000-0000-0000-0000-000000000001
       EVENTLANE_ADMIN_UUID=00000000-0000-0000-0000-000000000002

   The UUIDs must match the seed rows in `supabase_setup.sql`.

Demo sign-in creates a row in `user_sessions` with a SHA-256 token hash and a
seven-day expiry, kept in an HTTP-only cookie. Revoking on sign-out sets
`revoked_at`.

## Maintenance guide

| Change | File |
| --- | --- |
| Supabase REST access, sessions, persistence rules | eventlane/store.py |
| HTTP endpoints and static file serving | eventlane/api.py |
| Credentials and .env loading | eventlane/config.py |
| Event registration, waitlists and cancellations | eventlane/registration.py |
| Team hosting and membership rules | eventlane/teams.py |
| Requests from the web interface | eventlane/web/api-client.js |
| Team screens | eventlane/web/teams.js |
| Map and campus previews | eventlane/web/map.js and campus-hover-preview.js |
| Calendar, profile, proposals, review and navigation | eventlane/web/app.js |

Hosted-team records (team name, capacity, messages) stay in the browser
because the required database schema has no team-hosting table; membership
rules for them are still validated by the Python server. Proposal attachments
(PDF/DOCX kertas kerja and QR images) are stored as base64 in
`proposal_attachments.file_data` and streamed back through
`/api/events/{id}/attachments/{id}/download`.

Run the domain tests with `python -m unittest discover -s tests`.

Map polygons are derived from Natural Earth public-domain 1:50m Admin 0
Countries data.

## Merged build notes

This tree combines the Supabase-backed backend (`store.py`, `db.py`, `config.py`, session sign-in)
with the UI/UX branch (wider 3D map, campus hover preview, team distance label, top team navigation).

- Events now come from Supabase, not `data.js`. The 13 extra demo events from the UI/UX branch are in
  `supabase_extra_events.sql`; run it once in the SQL Editor after `supabase_setup.sql` and
  `supabase_demo_profiles.sql`. It is safe to re-run.
- Copy `.env.example` to `.env` and add your Supabase URL and publishable key.
