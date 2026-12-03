# Deploy Eventlane on Vercel

Extract this archive into the root of your Git repository. Import the repository in Vercel. Select the directory containing pyproject.toml and vercel.json as the Root Directory. Use the FastAPI preset and default build settings.

The supplied Supabase project URL and publishable key are configured. To switch projects, override SUPABASE_URL and SUPABASE_KEY together in Vercel. The backend expects the existing Eventlane schema and permissions. The original upload did not contain the referenced supabase_setup.sql migration.

Deploy. Open / to view the application and /api/health to test read access to the campuses table. A successful response contains ok and campuses. Redeploy after changing environment variables.

The entrypoint is eventlane.api:app. The frontend assets are included in the function bundle.
