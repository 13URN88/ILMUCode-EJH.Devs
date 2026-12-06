ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS theme text NOT NULL DEFAULT 'dark' CHECK (theme IN ('dark', 'light')),
    ADD COLUMN IF NOT EXISTS avatar_path text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS linkedin_url text NOT NULL DEFAULT '';

ALTER TABLE public.events
    ADD COLUMN IF NOT EXISTS event_end_date date,
    ADD COLUMN IF NOT EXISTS event_end_time time,
    ADD COLUMN IF NOT EXISTS registration_url text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS qr_path text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

UPDATE public.events
SET event_end_date = (event_date + event_time + interval '2 hours')::date,
    event_end_time = (event_date + event_time + interval '2 hours')::time
WHERE event_end_date IS NULL OR event_end_time IS NULL;

ALTER TABLE public.events
    ALTER COLUMN event_end_date SET NOT NULL,
    ALTER COLUMN event_end_time SET NOT NULL;

UPDATE public.events SET status = 'Published' WHERE status = 'Approved';

DROP POLICY IF EXISTS events_read ON public.events;
CREATE POLICY events_read ON public.events
    FOR SELECT TO anon, authenticated
    USING (
        deleted_at IS NULL
        AND (status = 'Published' OR owner_user_id = auth.uid() OR public.is_admin())
    );
REVOKE DELETE ON public.events FROM anon, authenticated;

ALTER TABLE public.proposal_attachments
    ALTER COLUMN file_data DROP NOT NULL,
    ADD COLUMN IF NOT EXISTS storage_path text NOT NULL DEFAULT '';

ALTER TABLE public.event_history DROP CONSTRAINT IF EXISTS event_history_action_check;
ALTER TABLE public.event_history ADD CONSTRAINT event_history_action_check
    CHECK (action IN ('Submitted', 'Updated', 'Approved', 'Needs amendments', 'Rejected', 'Published'));

CREATE TABLE IF NOT EXISTS public.event_teams (
    team_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id text NOT NULL REFERENCES public.events(event_id) ON DELETE CASCADE,
    host_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 60),
    capacity smallint NOT NULL CHECK (capacity BETWEEN 2 AND 20),
    join_mode text NOT NULL CHECK (join_mode IN ('open', 'request')),
    skills text NOT NULL DEFAULT '',
    about text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.event_team_members (
    team_id uuid NOT NULL REFERENCES public.event_teams(team_id) ON DELETE CASCADE,
    event_id text NOT NULL REFERENCES public.events(event_id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    status text NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
    joined_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (team_id, user_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS one_active_team_per_user_per_event
    ON public.event_team_members (event_id, user_id)
    WHERE status = 'approved';
CREATE INDEX IF NOT EXISTS event_team_members_event_status_idx
    ON public.event_team_members (event_id, status);

CREATE TABLE IF NOT EXISTS public.team_join_requests (
    request_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    team_id uuid NOT NULL REFERENCES public.event_teams(team_id) ON DELETE CASCADE,
    event_id text NOT NULL REFERENCES public.events(event_id) ON DELETE CASCADE,
    requester_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    host_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    message text NOT NULL CHECK (length(btrim(message)) BETWEEN 1 AND 1000),
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS team_join_requests_inbox_idx
    ON public.team_join_requests (host_user_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.team_messages (
    message_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    team_id uuid NOT NULL REFERENCES public.event_teams(team_id) ON DELETE CASCADE,
    sender_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 2000),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS team_messages_team_time_idx
    ON public.team_messages (team_id, created_at);

CREATE TABLE IF NOT EXISTS public.event_attendance (
    event_id text NOT NULL REFERENCES public.events(event_id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    status text NOT NULL CHECK (status IN ('Attended', 'Not attended')),
    recorded_by uuid NOT NULL REFERENCES auth.users(id),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (event_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.event_achievements (
    achievement_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id text NOT NULL REFERENCES public.events(event_id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    result text NOT NULL CHECK (length(btrim(result)) BETWEEN 1 AND 200),
    certificate_path text NOT NULL,
    verification_status text NOT NULL DEFAULT 'pending'
        CHECK (verification_status IN ('pending', 'verified', 'rejected')),
    verified_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    verified_at timestamptz,
    reason text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (event_id, user_id)
);

DROP POLICY IF EXISTS profiles_read_team_contacts ON public.profiles;
CREATE OR REPLACE FUNCTION public.can_view_profile(target_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT target_user = auth.uid()
        OR public.is_admin()
        OR EXISTS (
            SELECT 1
            FROM public.event_team_members mine
            JOIN public.event_team_members theirs ON theirs.team_id = mine.team_id
            JOIN public.event_teams t ON t.team_id = mine.team_id
            JOIN public.events e ON e.event_id = t.event_id
            WHERE mine.user_id = auth.uid() AND mine.status = 'approved'
              AND theirs.user_id = target_user AND theirs.status = 'approved'
              AND e.status = 'Published' AND e.deleted_at IS NULL
              AND (e.event_end_date + e.event_end_time) > (now() AT TIME ZONE 'Asia/Kuala_Lumpur')
        )
        OR EXISTS (
            SELECT 1 FROM public.team_join_requests r
            JOIN public.events e ON e.event_id = r.event_id
            WHERE r.host_user_id = auth.uid() AND r.requester_user_id = target_user
              AND r.status = 'pending'
              AND e.status = 'Published' AND e.deleted_at IS NULL
              AND (e.event_end_date + e.event_end_time) > (now() AT TIME ZONE 'Asia/Kuala_Lumpur')
        )
        OR EXISTS (
            SELECT 1 FROM public.team_join_requests r
            JOIN public.events e ON e.event_id = r.event_id
            WHERE r.requester_user_id = auth.uid() AND r.host_user_id = target_user
              AND r.status = 'pending'
              AND e.status = 'Published' AND e.deleted_at IS NULL
              AND (e.event_end_date + e.event_end_time) > (now() AT TIME ZONE 'Asia/Kuala_Lumpur')
        );
$$;
GRANT EXECUTE ON FUNCTION public.can_view_profile(uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.can_view_profile(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.can_read_profile_avatar(target_path text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.avatar_path = target_path
          AND (p.portfolio_visible IS TRUE OR public.can_view_profile(p.user_id) OR public.is_admin())
    );
$$;
GRANT EXECUTE ON FUNCTION public.can_read_profile_avatar(text) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.can_read_profile_avatar(text) FROM PUBLIC, anon;

DROP POLICY IF EXISTS profiles_read ON public.profiles;
CREATE POLICY profiles_read ON public.profiles
    FOR SELECT TO anon, authenticated
    USING (user_id = auth.uid() OR public.is_admin());

CREATE OR REPLACE VIEW public.visible_profiles WITH (security_invoker = false) AS
SELECT user_id, display_name, campus_code, interests, skills, portfolio_notes,
       avatar_path, linkedin_url
FROM public.profiles
WHERE portfolio_visible IS TRUE;
REVOKE ALL ON public.visible_profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.visible_profiles TO anon, authenticated;

CREATE OR REPLACE VIEW public.team_visible_profiles WITH (security_invoker = false) AS
SELECT p.user_id, p.display_name, p.campus_code, p.interests, p.skills,
       CASE WHEN p.portfolio_visible IS TRUE THEN p.portfolio_notes ELSE '' END AS portfolio_notes,
       CASE WHEN p.portfolio_visible IS TRUE THEN p.avatar_path ELSE '' END AS avatar_path,
       CASE WHEN p.portfolio_visible IS TRUE THEN p.linkedin_url ELSE '' END AS linkedin_url
FROM public.profiles p
WHERE p.portfolio_visible IS TRUE
   OR public.can_view_profile(p.user_id)
   OR EXISTS (
       SELECT 1 FROM public.event_achievements a JOIN public.events e ON e.event_id = a.event_id
       WHERE a.user_id = p.user_id AND e.owner_user_id = auth.uid() AND e.deleted_at IS NULL
   )
   OR EXISTS (
       SELECT 1 FROM public.event_attendance a JOIN public.events e ON e.event_id = a.event_id
       WHERE a.user_id = p.user_id AND e.owner_user_id = auth.uid() AND e.deleted_at IS NULL
   );
REVOKE ALL ON public.team_visible_profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.team_visible_profiles TO authenticated;

ALTER TABLE public.event_teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_team_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_join_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_achievements ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON public.campuses, public.event_categories TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;
GRANT SELECT ON public.events TO anon, authenticated;
GRANT SELECT ON public.proposal_attachments, public.event_history TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.bookmarks TO authenticated;
GRANT SELECT ON public.registrations TO authenticated;
GRANT SELECT ON public.notifications TO authenticated;
GRANT SELECT ON public.event_teams, public.event_team_members, public.team_join_requests,
    public.team_messages, public.event_attendance, public.event_achievements TO authenticated;

DROP POLICY IF EXISTS event_teams_read ON public.event_teams;
CREATE POLICY event_teams_read ON public.event_teams
    FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.events e
            WHERE e.event_id = event_teams.event_id AND e.status = 'Published'
              AND e.deleted_at IS NULL
              AND (e.event_end_date + e.event_end_time) > (now() AT TIME ZONE 'Asia/Kuala_Lumpur')
        )
    );

DROP POLICY IF EXISTS event_team_members_read ON public.event_team_members;
CREATE POLICY event_team_members_read ON public.event_team_members
    FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.event_teams t
            JOIN public.events e ON e.event_id = t.event_id
            WHERE t.team_id = event_team_members.team_id
              AND e.status = 'Published' AND e.deleted_at IS NULL
              AND (e.event_end_date + e.event_end_time) > (now() AT TIME ZONE 'Asia/Kuala_Lumpur')
              AND (event_team_members.status = 'approved'
                   OR event_team_members.user_id = auth.uid()
                   OR t.host_user_id = auth.uid()
                   OR public.is_admin())
        )
    );

DROP POLICY IF EXISTS team_join_requests_read ON public.team_join_requests;
CREATE POLICY team_join_requests_read ON public.team_join_requests
    FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.event_teams t
            JOIN public.events e ON e.event_id = t.event_id
            WHERE t.team_id = team_join_requests.team_id
              AND e.status = 'Published' AND e.deleted_at IS NULL
              AND (e.event_end_date + e.event_end_time) > (now() AT TIME ZONE 'Asia/Kuala_Lumpur')
              AND NOT public.is_admin()
              AND (team_join_requests.requester_user_id = auth.uid()
                   OR team_join_requests.host_user_id = auth.uid())
        )
    );

DROP POLICY IF EXISTS team_messages_read_members ON public.team_messages;
CREATE POLICY team_messages_read_members ON public.team_messages
    FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.event_team_members m
            JOIN public.event_teams t ON t.team_id = m.team_id
            JOIN public.events e ON e.event_id = t.event_id
            WHERE m.team_id = team_messages.team_id AND m.user_id = auth.uid()
              AND m.status = 'approved' AND e.status = 'Published' AND e.deleted_at IS NULL
              AND (e.event_end_date + e.event_end_time) > (now() AT TIME ZONE 'Asia/Kuala_Lumpur')
        )
    );
DROP POLICY IF EXISTS team_messages_send_members ON public.team_messages;
CREATE POLICY team_messages_send_members ON public.team_messages
    FOR INSERT TO authenticated
    WITH CHECK (
        sender_user_id = auth.uid() AND EXISTS (
            SELECT 1 FROM public.event_team_members m
            JOIN public.event_teams t ON t.team_id = m.team_id
            JOIN public.events e ON e.event_id = t.event_id
            WHERE m.team_id = team_messages.team_id AND m.user_id = auth.uid()
              AND m.status = 'approved' AND e.status = 'Published' AND e.deleted_at IS NULL
              AND (e.event_end_date + e.event_end_time) > (now() AT TIME ZONE 'Asia/Kuala_Lumpur')
        )
    );

DROP POLICY IF EXISTS event_attendance_read_self_host ON public.event_attendance;
CREATE POLICY event_attendance_read_self_host ON public.event_attendance
    FOR SELECT TO authenticated
    USING (
        user_id = auth.uid() OR public.is_admin() OR EXISTS (
            SELECT 1 FROM public.events e
            WHERE e.event_id = event_attendance.event_id AND e.owner_user_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS event_achievements_read_self_host_public ON public.event_achievements;
CREATE POLICY event_achievements_read_self_host_public ON public.event_achievements
    FOR SELECT TO authenticated
    USING (
        user_id = auth.uid() OR public.is_admin()
        OR (verification_status = 'verified' AND EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.user_id = event_achievements.user_id AND p.portfolio_visible IS TRUE
        ))
        OR EXISTS (
            SELECT 1 FROM public.events e
            WHERE e.event_id = event_achievements.event_id AND e.owner_user_id = auth.uid()
        )
    );

CREATE OR REPLACE FUNCTION public.host_event_team(
    p_event_id text, p_name text, p_capacity integer, p_join_mode text,
    p_skills text DEFAULT '', p_about text DEFAULT ''
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE v_user uuid := auth.uid(); v_team uuid;
BEGIN
    IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in to host a team.'; END IF;
    IF public.is_admin() THEN RAISE EXCEPTION 'Administrators cannot host teams.'; END IF;
    IF p_capacity NOT BETWEEN 2 AND 20 OR length(btrim(p_name)) NOT BETWEEN 1 AND 60
       OR p_join_mode NOT IN ('open', 'request') THEN RAISE EXCEPTION 'Check the team details.'; END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.events e
        WHERE e.event_id = p_event_id AND e.status = 'Published' AND e.deleted_at IS NULL
          AND (e.event_end_date + e.event_end_time) > (now() AT TIME ZONE 'Asia/Kuala_Lumpur')
    ) THEN RAISE EXCEPTION 'Choose a current event.'; END IF;
    IF EXISTS (
        SELECT 1 FROM public.event_team_members m
        WHERE m.event_id = p_event_id AND m.user_id = v_user AND m.status = 'approved'
    ) THEN RAISE EXCEPTION 'Leave your current team in this event before hosting another.'; END IF;
    INSERT INTO public.event_teams (event_id, host_user_id, name, capacity, join_mode, skills, about)
    VALUES (p_event_id, v_user, btrim(p_name), p_capacity, p_join_mode,
            left(coalesce(p_skills, ''), 400), left(coalesce(p_about, ''), 1000))
    RETURNING team_id INTO v_team;
    INSERT INTO public.event_team_members (team_id, event_id, user_id, status)
    VALUES (v_team, p_event_id, v_user, 'approved');
    RETURN v_team;
END;
$$;

CREATE OR REPLACE FUNCTION public.join_event_team(p_team_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE v_user uuid := auth.uid(); v_team public.event_teams%ROWTYPE; v_count integer;
BEGIN
    SELECT * INTO v_team FROM public.event_teams WHERE team_id = p_team_id FOR UPDATE;
    IF NOT FOUND OR NOT EXISTS (
        SELECT 1 FROM public.events e
        WHERE e.event_id = v_team.event_id AND e.status = 'Published' AND e.deleted_at IS NULL
          AND (e.event_end_date + e.event_end_time) > (now() AT TIME ZONE 'Asia/Kuala_Lumpur')
    )
       THEN RAISE EXCEPTION 'Team unavailable.'; END IF;
    IF public.is_admin() THEN RAISE EXCEPTION 'Administrators cannot join student teams.'; END IF;
    IF v_team.join_mode <> 'open' THEN RAISE EXCEPTION 'Send a request to join this team.'; END IF;
    IF EXISTS (SELECT 1 FROM public.event_team_members m WHERE m.event_id = v_team.event_id
               AND m.user_id = v_user AND m.status = 'approved' AND m.team_id <> p_team_id)
       THEN RAISE EXCEPTION 'Leave your current team in this event before joining another.'; END IF;
    SELECT count(*) INTO v_count FROM public.event_team_members m
    WHERE m.team_id = p_team_id AND m.status = 'approved';
    IF v_count >= v_team.capacity THEN RAISE EXCEPTION 'The team is full.'; END IF;
    INSERT INTO public.event_team_members (team_id, event_id, user_id, status)
    VALUES (p_team_id, v_team.event_id, v_user, 'approved')
    ON CONFLICT (team_id, user_id) DO UPDATE SET status = 'approved', joined_at = now();
END;
$$;

CREATE OR REPLACE FUNCTION public.request_event_team_join(p_team_id uuid, p_message text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE v_user uuid := auth.uid(); v_team public.event_teams%ROWTYPE; v_request uuid; v_name text; v_count integer;
BEGIN
    SELECT * INTO v_team FROM public.event_teams WHERE team_id = p_team_id FOR UPDATE;
    IF NOT FOUND OR v_team.join_mode <> 'request' OR NOT EXISTS (
        SELECT 1 FROM public.events e
        WHERE e.event_id = v_team.event_id AND e.status = 'Published' AND e.deleted_at IS NULL
          AND (e.event_end_date + e.event_end_time) > (now() AT TIME ZONE 'Asia/Kuala_Lumpur')
    ) THEN RAISE EXCEPTION 'This team is not accepting requests.'; END IF;
    IF public.is_admin() THEN RAISE EXCEPTION 'Administrators cannot request to join student teams.'; END IF;
    IF length(btrim(p_message)) NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION 'Write a short message to the host.'; END IF;
    IF EXISTS (SELECT 1 FROM public.event_team_members m WHERE m.event_id = v_team.event_id
               AND m.user_id = v_user AND m.status = 'approved')
       THEN RAISE EXCEPTION 'Leave your current team in this event before requesting another.'; END IF;
    SELECT count(*) INTO v_count FROM public.event_team_members m
    WHERE m.team_id = p_team_id AND m.status = 'approved';
    IF v_count >= v_team.capacity THEN RAISE EXCEPTION 'The team is full.'; END IF;
    IF EXISTS (SELECT 1 FROM public.team_join_requests r WHERE r.team_id = p_team_id
               AND r.requester_user_id = v_user AND r.status = 'pending')
       THEN RAISE EXCEPTION 'You already have a pending request for this team.'; END IF;
    INSERT INTO public.team_join_requests (team_id, event_id, requester_user_id, host_user_id, message)
    VALUES (p_team_id, v_team.event_id, v_user, v_team.host_user_id, left(btrim(p_message), 1000))
    RETURNING request_id INTO v_request;
    INSERT INTO public.event_team_members (team_id, event_id, user_id, status)
    VALUES (p_team_id, v_team.event_id, v_user, 'pending')
    ON CONFLICT (team_id, user_id) DO UPDATE SET status = 'pending', joined_at = now();
    SELECT coalesce(nullif(display_name, ''), 'A student') INTO v_name
    FROM public.profiles WHERE user_id = v_user;
    INSERT INTO public.notifications (user_id, message)
    VALUES (v_team.host_user_id, v_name || ' requested to join ' || v_team.name || '.');
    RETURN v_request;
END;
$$;

CREATE OR REPLACE FUNCTION public.review_event_team_request(
    p_team_id uuid, p_user_id uuid, p_decision text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE v_user uuid := auth.uid(); v_team public.event_teams%ROWTYPE; v_count integer; v_request uuid;
BEGIN
    SELECT * INTO v_team FROM public.event_teams WHERE team_id = p_team_id FOR UPDATE;
    IF NOT FOUND OR public.is_admin() OR v_team.host_user_id <> v_user OR p_decision NOT IN ('approve', 'decline')
       THEN RAISE EXCEPTION 'Request unavailable.'; END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.events e
        WHERE e.event_id = v_team.event_id AND e.status = 'Published' AND e.deleted_at IS NULL
          AND (e.event_end_date + e.event_end_time) > (now() AT TIME ZONE 'Asia/Kuala_Lumpur')
    ) THEN RAISE EXCEPTION 'This event has ended.'; END IF;
    SELECT request_id INTO v_request FROM public.team_join_requests
    WHERE team_id = p_team_id AND requester_user_id = p_user_id AND status = 'pending'
    ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
    IF v_request IS NULL THEN RAISE EXCEPTION 'There is no pending request.'; END IF;
    IF p_decision = 'approve' THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.events e
            WHERE e.event_id = v_team.event_id AND e.status = 'Published' AND e.deleted_at IS NULL
              AND (e.event_end_date + e.event_end_time) > (now() AT TIME ZONE 'Asia/Kuala_Lumpur')
        ) THEN RAISE EXCEPTION 'This event has ended.'; END IF;
        SELECT count(*) INTO v_count FROM public.event_team_members m
        WHERE m.team_id = p_team_id AND m.status = 'approved';
        IF v_count >= v_team.capacity THEN RAISE EXCEPTION 'The team is full.'; END IF;
        IF EXISTS (SELECT 1 FROM public.event_team_members m WHERE m.event_id = v_team.event_id
                   AND m.user_id = p_user_id AND m.status = 'approved' AND m.team_id <> p_team_id)
           THEN RAISE EXCEPTION 'This student already joined another team in the event.'; END IF;
        UPDATE public.event_team_members SET status = 'approved', joined_at = now()
        WHERE team_id = p_team_id AND user_id = p_user_id;
        UPDATE public.team_join_requests SET status = 'accepted', updated_at = now()
        WHERE request_id = v_request;
    ELSE
        UPDATE public.event_team_members SET status = 'rejected'
        WHERE team_id = p_team_id AND user_id = p_user_id;
        UPDATE public.team_join_requests SET status = 'declined', updated_at = now()
        WHERE request_id = v_request;
    END IF;
    INSERT INTO public.notifications (user_id, message)
    VALUES (p_user_id, v_team.name || ' ' || CASE WHEN p_decision = 'approve'
            THEN 'accepted your request.' ELSE 'declined your request.' END);
END;
$$;

CREATE OR REPLACE FUNCTION public.leave_event_team(p_team_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE v_user uuid := auth.uid();
BEGIN
    IF EXISTS (SELECT 1 FROM public.event_teams t WHERE t.team_id = p_team_id AND t.host_user_id = v_user)
       THEN RAISE EXCEPTION 'The host cannot leave their own team.'; END IF;
    DELETE FROM public.event_team_members WHERE team_id = p_team_id AND user_id = v_user;
    UPDATE public.team_join_requests SET status = 'cancelled', updated_at = now()
    WHERE team_id = p_team_id AND requester_user_id = v_user AND status = 'pending';
END;
$$;

CREATE OR REPLACE FUNCTION public.send_team_message(p_team_id uuid, p_body text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE v_user uuid := auth.uid(); v_message uuid; v_team public.event_teams%ROWTYPE;
BEGIN
    IF public.is_admin() OR length(btrim(p_body)) NOT BETWEEN 1 AND 2000 OR NOT EXISTS (
        SELECT 1 FROM public.event_team_members m
        JOIN public.event_teams t ON t.team_id = m.team_id
        JOIN public.events e ON e.event_id = t.event_id
        WHERE m.team_id = p_team_id AND m.user_id = v_user AND m.status = 'approved'
          AND e.status = 'Published' AND e.deleted_at IS NULL
          AND (e.event_end_date + e.event_end_time) > (now() AT TIME ZONE 'Asia/Kuala_Lumpur')
    ) THEN RAISE EXCEPTION 'Team chat is available to team members only.'; END IF;
    INSERT INTO public.team_messages (team_id, sender_user_id, body)
    VALUES (p_team_id, v_user, btrim(p_body)) RETURNING message_id INTO v_message;
    SELECT * INTO v_team FROM public.event_teams WHERE team_id = p_team_id;
    INSERT INTO public.notifications (user_id, message)
    SELECT m.user_id, 'New message in ' || v_team.name || '.'
    FROM public.event_team_members m
    WHERE m.team_id = p_team_id AND m.status = 'approved' AND m.user_id <> v_user;
    RETURN v_message;
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_event(
    p_event_id text, p_event jsonb, p_paper_path text DEFAULT '', p_paper_name text DEFAULT '',
    p_paper_type text DEFAULT '', p_qr_path text DEFAULT ''
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE v_user uuid := auth.uid(); v_id text; v_owner uuid; v_status text; v_actor_name text;
BEGIN
    IF v_user IS NULL THEN RAISE EXCEPTION 'Sign in to submit an event.'; END IF;
    IF length(btrim(coalesce(p_event->>'title', ''))) NOT BETWEEN 1 AND 160
       OR coalesce(p_event->>'campus_code', '') = ''
       OR coalesce(p_event->>'category_name', '') = '' THEN RAISE EXCEPTION 'Check the event details.'; END IF;
    IF (p_event->>'registration_deadline')::date > (p_event->>'event_date')::date
       OR ((p_event->>'event_end_date')::date + (p_event->>'event_end_time')::time)
          <= ((p_event->>'event_date')::date + (p_event->>'event_time')::time)
       THEN RAISE EXCEPTION 'Check the event dates and times.'; END IF;
    IF (p_event->>'capacity')::integer NOT BETWEEN 1 AND 5000
       OR (p_event->>'fee')::numeric NOT BETWEEN 0 AND 5000 THEN RAISE EXCEPTION 'Check capacity and fee.'; END IF;
    IF p_paper_path <> '' AND p_paper_type NOT IN (
        'application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ) THEN RAISE EXCEPTION 'Unsupported proposal file.'; END IF;
    IF p_event_id IS NULL OR p_event_id = '' THEN
        INSERT INTO public.events (
            title, description, campus_code, category_name, event_date, registration_deadline,
            event_time, event_end_date, event_end_time, venue, association, capacity, occupied,
            fee, eligibility, contact, status, owner_user_id, organiser_name, registration_url, qr_path
        ) VALUES (
            left(btrim(p_event->>'title'), 160), coalesce(p_event->>'description', ''),
            p_event->>'campus_code', p_event->>'category_name', (p_event->>'event_date')::date,
            (p_event->>'registration_deadline')::date, (p_event->>'event_time')::time,
            (p_event->>'event_end_date')::date, (p_event->>'event_end_time')::time,
            coalesce(p_event->>'venue', ''), coalesce(p_event->>'association', ''),
            (p_event->>'capacity')::integer, 0, (p_event->>'fee')::numeric,
            coalesce(p_event->>'eligibility', ''), coalesce(p_event->>'contact', ''),
            'Submitted', v_user, coalesce(nullif(p_event->>'organiser_name', ''), ''),
            coalesce(p_event->>'registration_url', ''), coalesce(p_qr_path, '')
        ) RETURNING event_id INTO v_id;
    ELSE
        SELECT owner_user_id, status INTO v_owner, v_status FROM public.events
        WHERE event_id = p_event_id AND deleted_at IS NULL FOR UPDATE;
        IF NOT FOUND OR (NOT public.is_admin() AND (v_owner IS DISTINCT FROM v_user OR v_status <> 'Needs amendments'))
           THEN RAISE EXCEPTION 'This proposal cannot be edited.'; END IF;
        v_id := p_event_id;
        UPDATE public.events SET
            title = left(btrim(p_event->>'title'), 160), description = coalesce(p_event->>'description', ''),
            campus_code = p_event->>'campus_code', category_name = p_event->>'category_name',
            event_date = (p_event->>'event_date')::date,
            registration_deadline = (p_event->>'registration_deadline')::date,
            event_time = (p_event->>'event_time')::time,
            event_end_date = (p_event->>'event_end_date')::date,
            event_end_time = (p_event->>'event_end_time')::time,
            venue = coalesce(p_event->>'venue', ''), association = coalesce(p_event->>'association', ''),
            capacity = (p_event->>'capacity')::integer,
            occupied = least(occupied, (p_event->>'capacity')::integer),
            fee = (p_event->>'fee')::numeric, eligibility = coalesce(p_event->>'eligibility', ''),
            contact = coalesce(p_event->>'contact', ''), registration_url = coalesce(p_event->>'registration_url', ''),
            qr_path = CASE WHEN coalesce(p_qr_path, '') = '' THEN qr_path ELSE p_qr_path END,
            status = CASE WHEN public.is_admin() THEN v_status ELSE 'Submitted' END
        WHERE event_id = p_event_id;
    END IF;
    IF p_paper_path <> '' THEN
        INSERT INTO public.proposal_attachments (event_id, filename, content_type, file_data, uploaded_by, storage_path)
        VALUES (v_id, left(p_paper_name, 255), p_paper_type, NULL, v_user, p_paper_path)
        ON CONFLICT (event_id) DO UPDATE SET filename = excluded.filename,
            content_type = excluded.content_type, file_data = NULL,
            uploaded_by = v_user, uploaded_at = now(), storage_path = excluded.storage_path;
    ELSIF NOT EXISTS (SELECT 1 FROM public.proposal_attachments a WHERE a.event_id = v_id) THEN
        RAISE EXCEPTION 'Upload the proposal brief first.';
    END IF;
    SELECT coalesce(nullif(display_name, ''), '') INTO v_actor_name
    FROM public.profiles WHERE user_id = v_user;
    INSERT INTO public.event_history (event_id, action, actor_user_id, actor_name)
    VALUES (v_id, CASE WHEN coalesce(p_event_id, '') <> '' AND public.is_admin()
                       THEN 'Updated' ELSE 'Submitted' END,
            v_user, coalesce(v_actor_name, ''));
    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.review_event_proposal(
    p_event_id text, p_status text, p_reason text DEFAULT ''
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE v_user uuid := auth.uid(); v_event public.events%ROWTYPE; v_name text;
BEGIN
    IF NOT public.is_admin() OR p_status NOT IN ('Published', 'Rejected', 'Needs amendments')
       THEN RAISE EXCEPTION 'Admin access required.'; END IF;
    SELECT * INTO v_event FROM public.events WHERE event_id = p_event_id AND deleted_at IS NULL FOR UPDATE;
    IF NOT FOUND OR v_event.status NOT IN ('Submitted', 'Needs amendments')
       THEN RAISE EXCEPTION 'This proposal is not awaiting review.'; END IF;
    UPDATE public.events SET status = p_status WHERE event_id = p_event_id;
    SELECT coalesce(nullif(display_name, ''), '') INTO v_name
    FROM public.profiles WHERE user_id = v_user;
    INSERT INTO public.event_history (event_id, action, actor_user_id, actor_name, reason)
    VALUES (p_event_id, p_status, v_user, coalesce(v_name, ''), left(coalesce(p_reason, ''), 400));
    IF v_event.owner_user_id IS NOT NULL THEN
        INSERT INTO public.notifications (user_id, message)
        VALUES (v_event.owner_user_id, v_event.title || ' · ' || p_status);
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_event_proposal(p_event_id text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required.'; END IF;
    UPDATE public.events SET deleted_at = now()
    WHERE event_id = p_event_id AND deleted_at IS NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_event_attendance(
    p_event_id text, p_status text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE v_user uuid := auth.uid(); v_event public.events%ROWTYPE;
BEGIN
    IF p_status NOT IN ('Attended', 'Not attended') THEN RAISE EXCEPTION 'Invalid attendance.'; END IF;
    SELECT * INTO v_event FROM public.events WHERE event_id = p_event_id AND deleted_at IS NULL;
    IF NOT FOUND OR (v_event.event_end_date + v_event.event_end_time) > (now() AT TIME ZONE 'Asia/Kuala_Lumpur')
       THEN RAISE EXCEPTION 'This event has not ended.'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.bookmarks b WHERE b.user_id = v_user AND b.event_id = p_event_id)
       THEN RAISE EXCEPTION 'Save the event first.'; END IF;
    INSERT INTO public.event_attendance (event_id, user_id, status, recorded_by)
    VALUES (p_event_id, v_user, p_status, v_user)
    ON CONFLICT (event_id, user_id) DO UPDATE SET status = excluded.status,
        recorded_by = excluded.recorded_by, updated_at = now();
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_event_achievement(
    p_event_id text, p_result text, p_certificate_path text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE v_user uuid := auth.uid(); v_event public.events%ROWTYPE; v_achievement uuid;
BEGIN
    SELECT * INTO v_event FROM public.events
    WHERE event_id = p_event_id AND status = 'Published' AND deleted_at IS NULL;
    IF NOT FOUND OR (v_event.event_end_date + v_event.event_end_time) > (now() AT TIME ZONE 'Asia/Kuala_Lumpur')
       THEN RAISE EXCEPTION 'This event has not ended.'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.bookmarks b WHERE b.user_id = v_user AND b.event_id = p_event_id)
       THEN RAISE EXCEPTION 'Save the event first.'; END IF;
    IF length(btrim(p_result)) NOT BETWEEN 1 AND 200 OR p_certificate_path = ''
       THEN RAISE EXCEPTION 'Add an achievement and certificate.'; END IF;
    INSERT INTO public.event_achievements (event_id, user_id, result, certificate_path)
    VALUES (p_event_id, v_user, left(btrim(p_result), 200), p_certificate_path)
    ON CONFLICT (event_id, user_id) DO UPDATE SET result = excluded.result,
        certificate_path = excluded.certificate_path, verification_status = 'pending',
        verified_by = NULL, verified_at = NULL, reason = '', updated_at = now()
    RETURNING achievement_id INTO v_achievement;
    IF v_event.owner_user_id IS NOT NULL THEN
        INSERT INTO public.notifications (user_id, message)
        VALUES (v_event.owner_user_id, 'Achievement awaiting validation for ' || v_event.title || '.');
    END IF;
    RETURN v_achievement;
END;
$$;

CREATE OR REPLACE FUNCTION public.review_event_achievement(
    p_achievement_id uuid, p_status text, p_reason text DEFAULT ''
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE v_user uuid := auth.uid(); v_item public.event_achievements%ROWTYPE; v_owner uuid;
BEGIN
    IF p_status NOT IN ('verified', 'rejected') THEN RAISE EXCEPTION 'Invalid decision.'; END IF;
    SELECT a INTO v_item
    FROM public.event_achievements a JOIN public.events e ON e.event_id = a.event_id
    WHERE a.achievement_id = p_achievement_id FOR UPDATE OF a;
    IF NOT FOUND THEN RAISE EXCEPTION 'Review unavailable.'; END IF;
    SELECT owner_user_id INTO v_owner FROM public.events WHERE event_id = v_item.event_id;
    IF (v_owner IS DISTINCT FROM v_user AND NOT public.is_admin()) OR v_item.user_id = v_user
       OR v_item.verification_status <> 'pending' THEN RAISE EXCEPTION 'Review unavailable.'; END IF;
    UPDATE public.event_achievements SET verification_status = p_status,
        verified_by = v_user, verified_at = now(), reason = left(coalesce(p_reason, ''), 400), updated_at = now()
    WHERE achievement_id = p_achievement_id;
    INSERT INTO public.notifications (user_id, message)
    VALUES (v_item.user_id, 'Achievement ' || p_status || ' · ' || v_item.result);
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_notifications_read()
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
    UPDATE public.notifications SET read_at = now()
    WHERE user_id = auth.uid() AND read_at IS NULL;
$$;

CREATE OR REPLACE FUNCTION public.admin_update_profile(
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

GRANT EXECUTE ON FUNCTION public.host_event_team(text, text, integer, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.join_event_team(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.request_event_team_join(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.review_event_team_request(uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.leave_event_team(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.send_team_message(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_event(text, jsonb, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.review_event_proposal(text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_event_proposal(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_event_attendance(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_event_achievement(text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.review_event_achievement(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_notifications_read() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_profile(uuid, text, text, text, text, text, text, text, boolean) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.host_event_team(text, text, integer, text, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.join_event_team(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.request_event_team_join(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.review_event_team_request(uuid, uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.leave_event_team(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.send_team_message(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.submit_event(text, jsonb, text, text, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.review_event_proposal(text, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.delete_event_proposal(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.record_event_attendance(text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.submit_event_achievement(text, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.review_event_achievement(uuid, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.mark_notifications_read() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_update_profile(uuid, text, text, text, text, text, text, text, boolean) FROM PUBLIC, anon;

INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('eventually-private', 'eventually-private', false, 5242880)
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 5242880;

DROP POLICY IF EXISTS eventually_storage_upload_own ON storage.objects;
CREATE POLICY eventually_storage_upload_own ON storage.objects
    FOR INSERT TO authenticated
    WITH CHECK (
        bucket_id = 'eventually-private'
        AND (storage.foldername(name))[1] = auth.uid()::text
    );
DROP POLICY IF EXISTS eventually_storage_read_permitted ON storage.objects;
CREATE POLICY eventually_storage_read_permitted ON storage.objects
    FOR SELECT TO authenticated
    USING (
        bucket_id = 'eventually-private'
        AND (
            (storage.foldername(name))[1] = auth.uid()::text
            OR public.can_read_profile_avatar(name)
            OR EXISTS (SELECT 1 FROM public.events e
                       WHERE e.qr_path = name AND e.status = 'Published' AND e.deleted_at IS NULL)
            OR EXISTS (SELECT 1 FROM public.proposal_attachments a
                       JOIN public.events e ON e.event_id = a.event_id
                       WHERE a.storage_path = name
                         AND (e.owner_user_id = auth.uid() OR public.is_admin()))
            OR EXISTS (SELECT 1 FROM public.event_achievements a
                       JOIN public.events e ON e.event_id = a.event_id
                       WHERE a.certificate_path = name
                         AND (a.user_id = auth.uid() OR e.owner_user_id = auth.uid() OR public.is_admin()
                              OR (a.verification_status = 'verified' AND EXISTS (
                                  SELECT 1 FROM public.profiles p
                                  WHERE p.user_id = a.user_id AND p.portfolio_visible IS TRUE
                              ))))
        )
    );

DELETE FROM public.events
WHERE event_id IN ('event-0', 'event-1', 'event-2', 'event-3', 'event-4', 'event-5', 'event-6', 'event-7', 'event-8')
  AND owner_user_id IS NULL
  AND contact = 'Demo organiser';
DELETE FROM public.teammates WHERE teammate_id IN ('amira', 'danial', 'nabila', 'isaac');
