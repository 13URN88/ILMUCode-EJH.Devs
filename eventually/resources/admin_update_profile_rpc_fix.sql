-- Run this in the Supabase SQL Editor if admin profile saves fail with
-- "Could not find the function public.admin_update_profile ... in the schema cache".
-- Recreate the RPC with the exact named arguments sent by supabase_app.py.
DROP FUNCTION IF EXISTS public.admin_update_profile(uuid, text, text, text, text, text, text, text, boolean);

CREATE FUNCTION public.admin_update_profile(
    p_user_id uuid, p_display_name text, p_campus_code text, p_role text,
    p_theme text, p_skills text, p_interests text, p_portfolio_notes text,
    p_portfolio_visible boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required.'; END IF;
    IF p_user_id IS NULL OR length(btrim(coalesce(p_display_name, ''))) NOT BETWEEN 1 AND 90
       OR p_role NOT IN ('student', 'admin') OR p_theme NOT IN ('dark', 'light')
       THEN RAISE EXCEPTION 'Check the user settings.'; END IF;
    IF p_user_id = auth.uid() AND p_role <> 'admin'
       THEN RAISE EXCEPTION 'You cannot remove your own administrator role.'; END IF;
    UPDATE public.profiles SET
        display_name = left(btrim(p_display_name), 90),
        campus_code = nullif(p_campus_code, ''),
        role = p_role,
        theme = p_theme,
        skills = left(coalesce(p_skills, ''), 400),
        interests = left(coalesce(p_interests, ''), 400),
        portfolio_notes = left(coalesce(p_portfolio_notes, ''), 1000),
        portfolio_visible = coalesce(p_portfolio_visible, false)
    WHERE user_id = p_user_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'User profile unavailable.'; END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_update_profile(uuid, text, text, text, text, text, text, text, boolean) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.admin_update_profile(uuid, text, text, text, text, text, text, text, boolean) FROM PUBLIC, anon;
NOTIFY pgrst, 'reload schema';
