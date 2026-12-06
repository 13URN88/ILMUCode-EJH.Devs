# Eventually.

Eventually. is a FastAPI site whose application data, sign-in, and uploads are stored in Supabase. Discover, Calendar, My Events, Find a Teammate, Profile, and admin review use the authenticated Supabase session and the row-level security policies in the SQL setup.

## Connect Supabase

1. If the supplied base schema has not already been applied, run it once in the Supabase SQL Editor.
2. Run `eventually/resources/supabase_upgrade.sql`. It adds event end times, profile fields, team membership and requests, private team chat, achievement records, storage policies, and the database actions used by the site. Run the upgrade after the base schema; it adds required non-null event end-time fields and removes only the bundled sample rows.
3. In the Supabase Dashboard, open **Authentication**, then **Users** to create accounts, or use the Create account form on the sign-in page. If email confirmation is enabled, users must confirm their address before signing in.
4. If the site needs an administrator, set the profile role from the SQL Editor:

   ```sql
   UPDATE public.profiles
   SET role = 'admin'
   WHERE user_id = (SELECT id FROM auth.users WHERE email = 'admin@example.com');
   ```

If admin profile saves fail with a `Could not find the function public.admin_update_profile ... in the schema cache` error, run [`eventually/resources/admin_update_profile_rpc_fix.sql`](eventually/resources/admin_update_profile_rpc_fix.sql) in the Supabase SQL Editor. It recreates the RPC with the argument names expected by the app, restores authenticated-only execution, and asks PostgREST to reload its schema cache.

The upgrade removes only the nine bundled catalogue rows matching their seeded IDs and contact marker, plus four bundled teammate-directory rows. Submitted proposals and user-created records are left in place.

## Run locally

Python 3.12 is required. In PowerShell, from this folder:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
if (!(Test-Path .env)) { Copy-Item .env.example .env }
# Fill in SUPABASE_URL and SUPABASE_ANON_KEY in .env, then run:
python -m uvicorn --env-file .env eventually.api:app --reload
```

Open http://127.0.0.1:8000. The site never needs the Supabase service-role key. Keep that key out of the app and repository; database actions use the user's Supabase access token and RLS.

For deployment, set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `EVENTUALLY_ORIGIN` in the host's secret/environment settings. Set `EVENTUALLY_ORIGIN` to the site's HTTPS origin so cookies are secure and origin checks match the deployed address.

## Deploy to Vercel

The root `index.py` exposes the FastAPI application for Vercel's Python runtime. Import this repository into Vercel with the project root set to this folder. Vercel detects FastAPI and installs the dependencies from `requirements.txt`; no custom build command or output directory is needed. See [Vercel's FastAPI deployment guide](https://vercel.com/docs/frameworks/backend/fastapi).

For step-by-step Supabase environment-variable setup, see [`VERCEL_ENV_SETUP.md`](VERCEL_ENV_SETUP.md).

In the Vercel project settings, add these environment variables for Production:

- `SUPABASE_URL`: your Supabase project URL.
- `SUPABASE_ANON_KEY`: your Supabase publishable key (or legacy anon key). Never use the service-role key here.
- `EVENTUALLY_ORIGIN`: your production site origin, such as `https://events.example.com`, with no trailing slash.

If you use Preview deployments, leave `EVENTUALLY_ORIGIN` unset for Preview so the app checks the preview deployment's own origin, or set it to the exact preview URL. Add the production URL and any preview URLs you use to **Supabase Dashboard → Authentication → URL Configuration**. Set the Site URL to your production origin and allow the `/login` redirect URL used by signup confirmation emails.

After adding the variables, import the repository in Vercel with this folder as the project root and deploy, or run `vercel` for a preview followed by `vercel --prod` for production. Ensure the base Supabase schema and `eventually/resources/supabase_upgrade.sql` have been applied before users access the site. Keep `.env` local; it is excluded by `.gitignore`.

## Notifications

Join requests and team chat create private in-app rows in `public.notifications`. The current page refreshes them every 15 seconds; hosts also see join requests in their Inbox. For email or push later, add a database webhook on notification inserts and send the payload to an Edge Function. Keep provider credentials in Edge Function secrets and make delivery idempotent using `notification_id`.

For instant in-app updates, add `public.notifications` to the `supabase_realtime` publication and subscribe to changes filtered to the signed-in user's `user_id`, with RLS still enabled. This app currently keeps the Supabase access token in an HTTP-only cookie, so the browser cannot subscribe directly yet; add a browser Supabase Auth client or a server-side realtime bridge first. Postgres Changes is the simpler starting point; Supabase recommends Broadcast for a higher-scale design.

## Main files

| Path | Purpose |
|---|---|
| `eventually/api.py` | FastAPI routes, Supabase Auth cookies, uploads, and file delivery |
| `eventually/supabase.py` | Supabase Auth, PostgREST, and Storage requests |
| `eventually/supabase_app.py` | Supabase-backed page state and user actions |
| `eventually/resources/supabase_upgrade.sql` | Additive schema, RLS policies, and secure database actions |
| `eventually/templates/landing.html` | Site shell and Discover layout |
| `eventually/static/app.js` | Page rendering and user interactions |
