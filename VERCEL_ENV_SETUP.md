# Add Supabase settings to Vercel

Use this guide to connect the ILMUCode deployment to the existing Supabase project. You need access to both the Vercel project and the Supabase project.

## 1. Copy the Supabase project URL and publishable key

In Supabase, open the project and go to **Connect** or **Project Settings → API Keys**. Copy:

- The Project URL, which looks like `https://your-project-ref.supabase.co`.
- The **Publishable key**, which starts with `sb_publishable_`.

This app accepts the publishable key through the environment variable `SUPABASE_ANON_KEY`. The name is kept for compatibility; use the publishable key value. Do not use a `secret` or `service_role` key.

## 2. Add the variables in Vercel

1. Open the Vercel Dashboard and select the ILMUCode project.
2. Open **Settings → Environment Variables**.
3. Add these variables:

   | Name | Value | Environment |
   |---|---|---|
   | `SUPABASE_URL` | The Supabase Project URL copied above | Production and Preview if you will test previews |
   | `SUPABASE_ANON_KEY` | The Supabase `sb_publishable_...` key copied above | Production and Preview if you will test previews |
   | `EVENTUALLY_ORIGIN` | Your production origin, e.g. `https://your-project.vercel.app`, with no trailing slash | Production only |

   Keep the values in Vercel settings rather than adding them to source files or committing `.env`.

4. Save the variables. Vercel only applies changed variables to new deployments, so redeploy the project.

For Preview deployments, leave `EVENTUALLY_ORIGIN` unset. The app will use the preview request's origin. If you set it for Preview, it must exactly match that preview URL.

## 3. Allow the authentication redirect in Supabase

In Supabase, open **Authentication → URL Configuration**:

- Set **Site URL** to the production origin, such as `https://your-project.vercel.app`.
- Add `https://your-project.vercel.app/login` to **Redirect URLs**.
- If you use Preview deployments for sign-up, add the preview `/login` URLs too, or configure an appropriate Vercel preview wildcard.

## 4. Make sure the database is ready

Before testing the site, confirm the Supabase base schema and `eventually/resources/supabase_upgrade.sql` have been applied to the project. These environment variables connect the app; they do not create database tables or policies.

## 5. Check the deployment

Open the deployment URL, sign in or create an account, and check that Discover loads events. If you changed an environment variable, redeploy before checking again.

References: [Vercel environment variables](https://vercel.com/docs/environment-variables), [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys), and [Supabase Auth redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls).
