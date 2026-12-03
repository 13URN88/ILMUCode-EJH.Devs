-- Demo profile rows. Run AFTER creating the two demo users in
-- Dashboard → Authentication → Users → "Add user" (email confirmation off):
--   student@demo.eventlane
--   admin@demo.eventlane
-- Replace the two placeholder UUIDs below with those users' User IDs
-- (copy them from the Authentication → Users table).

INSERT INTO public.profiles (user_id, role, display_name, campus_code, interests, skills, portfolio_notes, portfolio_visible) VALUES
    ('00000000-0000-0000-0000-000000000001', 'student', 'Aina Rahman', 'UKM', 'Technology, research', '', '', false),
    ('00000000-0000-0000-0000-000000000002', 'admin', 'Eventlane Admin', 'UKM', '', '', '', false)
ON CONFLICT (user_id) DO UPDATE SET
    role = EXCLUDED.role,
    display_name = EXCLUDED.display_name,
    campus_code = EXCLUDED.campus_code,
    interests = EXCLUDED.interests;
