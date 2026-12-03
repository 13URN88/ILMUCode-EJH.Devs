-- Eventlane backend patch. Run this AFTER the schema script in Supabase SQL
-- Editor. It adapts the existing tables for the FastAPI backend.
--
-- BEFORE running:
--   1. Dashboard → Authentication → Users → "Add user":
--        student@demo.eventlane  (choose any password, disable email confirmation)
--        admin@demo.eventlane    (choose any password, disable email confirmation)
--   2. Copy both User IDs from the users table.
--   3. Replace <STUDENT-USER-ID> and <ADMIN-USER-ID> in section D below.
--
-- AFTER running:
--   Put the same UUIDs in .env as EVENTLANE_STUDENT_UUID and
--   EVENTLANE_ADMIN_UUID.

-- A. Optional column for the organiser's Google Form responder link.
ALTER TABLE public.events ADD COLUMN IF NOT EXISTS form_url text;

-- B. Allow QR images (PNG/JPEG) in proposal_attachments, not only PDF/DOCX.
ALTER TABLE public.proposal_attachments DROP CONSTRAINT IF EXISTS proposal_attachments_content_type_check;
ALTER TABLE public.proposal_attachments ADD CONSTRAINT proposal_attachments_content_type_check CHECK (
    content_type IN (
        'application/pdf',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'image/png',
        'image/jpeg'
    )
);

-- C. The Python backend authenticates demo users through its own user_sessions
--    rows while connecting with the publishable key (anon role), so the anon
--    role needs full access alongside the existing authenticated policies.
GRANT USAGE ON SCHEMA public TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO anon;

DROP POLICY IF EXISTS "anon backend access" ON public.campuses;
CREATE POLICY "anon backend access" ON public.campuses FOR ALL TO anon USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon backend access" ON public.event_categories;
CREATE POLICY "anon backend access" ON public.event_categories FOR ALL TO anon USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon backend access" ON public.profiles;
CREATE POLICY "anon backend access" ON public.profiles FOR ALL TO anon USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon backend access" ON public.user_sessions;
CREATE POLICY "anon backend access" ON public.user_sessions FOR ALL TO anon USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon backend access" ON public.events;
CREATE POLICY "anon backend access" ON public.events FOR ALL TO anon USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon backend access" ON public.proposal_attachments;
CREATE POLICY "anon backend access" ON public.proposal_attachments FOR ALL TO anon USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon backend access" ON public.event_history;
CREATE POLICY "anon backend access" ON public.event_history FOR ALL TO anon USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon backend access" ON public.registrations;
CREATE POLICY "anon backend access" ON public.registrations FOR ALL TO anon USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon backend access" ON public.bookmarks;
CREATE POLICY "anon backend access" ON public.bookmarks FOR ALL TO anon USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon backend access" ON public.teammates;
CREATE POLICY "anon backend access" ON public.teammates FOR ALL TO anon USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon backend access" ON public.teammate_invitations;
CREATE POLICY "anon backend access" ON public.teammate_invitations FOR ALL TO anon USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon backend access" ON public.notifications;
CREATE POLICY "anon backend access" ON public.notifications FOR ALL TO anon USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon backend access" ON public.roadmaps;
CREATE POLICY "anon backend access" ON public.roadmaps FOR ALL TO anon USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "anon backend access" ON public.roadmap_steps;
CREATE POLICY "anon backend access" ON public.roadmap_steps FOR ALL TO anon USING (true) WITH CHECK (true);

-- D. Demo accounts are in supabase_demo_profiles.sql so this script runs
--    without any editing.

-- E. Remove duplicate teammates left by an earlier version of this script.
DELETE FROM public.teammates WHERE teammate_id LIKE '00000000-%';
