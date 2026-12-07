# Eventually.

Eventually is a campus-events platform for university students across Malaysia. Students can discover upcoming and ongoing events, browse campus locations, plan with a calendar, save events, track participation, and manage their profiles.

Students can also find teammates for events, join open teams or request to join, and communicate with approved teammates in private team chats. Students who want to organize an event can submit a proposal and follow its review status.

Administrators can review event proposals, browse student-created teams, and manage user profiles and account roles. Event, team, profile, participation, message, and notification data is managed through Supabase.

For Desktop, [Visit the website](https://ilmucode-ejhdevs.vercel.app).

## Deploy to Vercel

1. Import the repository with its root directory set to the repository root. The FastAPI preset serves `app.py` and routes requests to the app.
2. In Supabase, open **Connect** and copy the **Session pooler** connection string into Vercel's `DATABASE_URL`. Add `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` for the same project. Set `EVENTUALLY_ORIGIN` to your production site URL if you use it to enforce a specific origin.
3. For a new database, provision Eventually's Supabase base schema, then run [supabase_extensions.sql](eventually/supabase_extensions.sql) in the Supabase SQL Editor. Apply future schema changes there before deploying the code that uses them.
4. Deploy or redeploy after saving the environment variables. Open `/` to verify the sign-in page loads, then sign in to verify the database connection.

To send organiser email notifications, set `RESEND_API_KEY` and `MAIL_FROM` in Vercel. Use a sender address on a domain verified in Resend. Set `EVENTUALLY_ORIGIN` to include a link back to the app in each notification. Students can still send and receive in-app messages when email is unavailable.

For password recovery, add your production `/reset-password` URL to **Supabase Authentication → URL Configuration → Redirect URLs**. Keep the recovery email template's confirmation link and configure custom SMTP in Supabase so recovery emails reach students outside the project team.
