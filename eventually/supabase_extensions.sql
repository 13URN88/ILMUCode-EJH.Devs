ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS avatar_file_id uuid,
    ADD COLUMN IF NOT EXISTS linkedin_url text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS theme text NOT NULL DEFAULT 'dark' CHECK (theme IN ('light', 'dark'));

ALTER TABLE public.events
    ADD COLUMN IF NOT EXISTS event_end_at timestamptz,
    ADD COLUMN IF NOT EXISTS registration_url text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS qr_file_id uuid,
    ADD COLUMN IF NOT EXISTS proposal_file_id uuid,
    ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

ALTER TABLE public.registrations
    ADD COLUMN IF NOT EXISTS attendance_status text NOT NULL DEFAULT ''
        CHECK (attendance_status IN ('', 'Attended', 'Not attended'));

CREATE TABLE IF NOT EXISTS public.eventually_files (
    file_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    event_id text REFERENCES public.events(event_id) ON DELETE SET NULL,
    kind text NOT NULL CHECK (kind IN ('avatar', 'qr', 'paper', 'certificate')),
    filename text NOT NULL CHECK (length(filename) BETWEEN 1 AND 140),
    content_type text NOT NULL,
    file_data bytea NOT NULL,
    uploaded_at timestamptz NOT NULL DEFAULT now(),
    CHECK (octet_length(file_data) BETWEEN 1 AND 5242880),
    CHECK (
        (kind = 'avatar' AND content_type IN ('image/png', 'image/jpeg')) OR
        (kind = 'qr' AND content_type IN ('image/png', 'image/jpeg')) OR
        (kind = 'paper' AND content_type IN (
            'application/pdf',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        )) OR
        (kind = 'certificate' AND content_type IN ('application/pdf', 'image/png', 'image/jpeg'))
    )
);

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.profiles'::regclass
                   AND conname='profiles_avatar_file_fk') THEN
        ALTER TABLE public.profiles ADD CONSTRAINT profiles_avatar_file_fk
            FOREIGN KEY (avatar_file_id) REFERENCES public.eventually_files(file_id) ON DELETE SET NULL;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.events'::regclass
                   AND conname='events_qr_file_fk') THEN
        ALTER TABLE public.events ADD CONSTRAINT events_qr_file_fk
            FOREIGN KEY (qr_file_id) REFERENCES public.eventually_files(file_id) ON DELETE SET NULL;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.events'::regclass
                   AND conname='events_proposal_file_fk') THEN
        ALTER TABLE public.events ADD CONSTRAINT events_proposal_file_fk
            FOREIGN KEY (proposal_file_id) REFERENCES public.eventually_files(file_id) ON DELETE SET NULL;
    END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS public.eventually_teams (
    team_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id text NOT NULL REFERENCES public.events(event_id) ON DELETE CASCADE,
    host_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 60),
    capacity integer NOT NULL CHECK (capacity BETWEEN 2 AND 20),
    join_mode text NOT NULL CHECK (join_mode IN ('open', 'request')),
    skills text NOT NULL DEFAULT '',
    about text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.eventually_team_members (
    team_id uuid NOT NULL REFERENCES public.eventually_teams(team_id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    status text NOT NULL CHECK (status IN ('approved', 'pending', 'rejected')),
    joined_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (team_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.eventually_team_messages (
    message_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    team_id uuid NOT NULL REFERENCES public.eventually_teams(team_id) ON DELETE CASCADE,
    sender_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 2000),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.eventually_direct_messages (
    message_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    sender_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    recipient_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 1000),
    created_at timestamptz NOT NULL DEFAULT now(),
    read_at timestamptz,
    CHECK (sender_user_id <> recipient_user_id)
);

CREATE TABLE IF NOT EXISTS public.eventually_achievements (
    achievement_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    event_id text NOT NULL REFERENCES public.events(event_id) ON DELETE CASCADE,
    result text NOT NULL CHECK (length(btrim(result)) BETWEEN 1 AND 200),
    certificate_file_id uuid REFERENCES public.eventually_files(file_id) ON DELETE RESTRICT,
    verification_status text NOT NULL DEFAULT 'pending'
        CHECK (verification_status IN ('pending', 'verified', 'rejected')),
    verified_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    verified_at timestamptz,
    reason text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, event_id)
);

CREATE INDEX IF NOT EXISTS eventually_teams_event_idx ON public.eventually_teams (event_id);
CREATE INDEX IF NOT EXISTS eventually_team_members_user_idx ON public.eventually_team_members (user_id, status);
CREATE INDEX IF NOT EXISTS eventually_direct_messages_thread_idx
    ON public.eventually_direct_messages (sender_user_id, recipient_user_id, created_at);
CREATE INDEX IF NOT EXISTS eventually_team_messages_thread_idx
    ON public.eventually_team_messages (team_id, created_at, message_id);
CREATE INDEX IF NOT EXISTS eventually_achievements_event_status_idx
    ON public.eventually_achievements (event_id, verification_status);
CREATE INDEX IF NOT EXISTS eventually_files_owner_idx ON public.eventually_files (owner_user_id, kind);

CREATE OR REPLACE FUNCTION public.sync_event_occupied()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
    old_count integer := 0;
    new_count integer := 0;
BEGIN
    IF TG_OP <> 'INSERT' AND OLD.status <> 'Waitlisted' THEN
        old_count := 1;
    END IF;
    IF TG_OP <> 'DELETE' AND NEW.status <> 'Waitlisted' THEN
        new_count := 1;
    END IF;
    IF TG_OP = 'INSERT' THEN
        UPDATE public.events SET occupied = occupied + new_count WHERE event_id = NEW.event_id;
        RETURN NEW;
    ELSIF TG_OP = 'DELETE' THEN
        UPDATE public.events SET occupied = GREATEST(0, occupied - old_count) WHERE event_id = OLD.event_id;
        RETURN OLD;
    ELSIF OLD.event_id = NEW.event_id THEN
        UPDATE public.events SET occupied = GREATEST(0, occupied + new_count - old_count)
        WHERE event_id = NEW.event_id;
        RETURN NEW;
    END IF;
    UPDATE public.events SET occupied = GREATEST(0, occupied - old_count) WHERE event_id = OLD.event_id;
    UPDATE public.events SET occupied = occupied + new_count WHERE event_id = NEW.event_id;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS registrations_sync_occupied ON public.registrations;
CREATE TRIGGER registrations_sync_occupied
    AFTER INSERT OR UPDATE OF status, event_id OR DELETE ON public.registrations
    FOR EACH ROW EXECUTE FUNCTION public.sync_event_occupied();

CREATE OR REPLACE FUNCTION public.set_achievement_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS eventually_achievements_set_updated_at ON public.eventually_achievements;
CREATE TRIGGER eventually_achievements_set_updated_at
    BEFORE UPDATE ON public.eventually_achievements
    FOR EACH ROW EXECUTE FUNCTION public.set_achievement_updated_at();

ALTER TABLE public.eventually_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.eventually_teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.eventually_team_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.eventually_direct_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.eventually_team_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.eventually_achievements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS eventually_files_read ON public.eventually_files;
CREATE POLICY eventually_files_read ON public.eventually_files
    FOR SELECT TO authenticated
    USING (
        owner_user_id = auth.uid() OR public.is_admin() OR
        (kind = 'avatar' AND EXISTS (
            SELECT 1 FROM public.profiles p WHERE p.avatar_file_id = eventually_files.file_id
        )) OR
        (kind = 'qr' AND EXISTS (
            SELECT 1 FROM public.events e
            WHERE e.qr_file_id = eventually_files.file_id AND e.status = 'Published' AND e.deleted_at IS NULL
        )) OR
        (kind = 'paper' AND EXISTS (
            SELECT 1 FROM public.events e
            WHERE e.proposal_file_id = eventually_files.file_id AND e.owner_user_id = auth.uid()
        )) OR
        (kind = 'certificate' AND EXISTS (
            SELECT 1 FROM public.eventually_achievements a JOIN public.events e USING (event_id)
            WHERE a.certificate_file_id = eventually_files.file_id AND e.owner_user_id = auth.uid()
        ))
    );
DROP POLICY IF EXISTS eventually_files_insert_owner ON public.eventually_files;
CREATE POLICY eventually_files_insert_owner ON public.eventually_files
    FOR INSERT TO authenticated WITH CHECK (owner_user_id = auth.uid());
DROP POLICY IF EXISTS eventually_files_update_owner_admin ON public.eventually_files;
CREATE POLICY eventually_files_update_owner_admin ON public.eventually_files
    FOR UPDATE TO authenticated USING (owner_user_id = auth.uid() OR public.is_admin())
    WITH CHECK (owner_user_id = auth.uid() OR public.is_admin());
DROP POLICY IF EXISTS eventually_files_delete_owner_admin ON public.eventually_files;
CREATE POLICY eventually_files_delete_owner_admin ON public.eventually_files
    FOR DELETE TO authenticated USING (owner_user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS eventually_teams_read ON public.eventually_teams;
CREATE POLICY eventually_teams_read ON public.eventually_teams
    FOR SELECT TO authenticated USING (
        host_user_id = auth.uid() OR EXISTS (
            SELECT 1 FROM public.events e
            WHERE e.event_id = eventually_teams.event_id AND e.status = 'Published' AND e.deleted_at IS NULL
        ) OR public.is_admin()
    );
DROP POLICY IF EXISTS eventually_teams_insert_host ON public.eventually_teams;
CREATE POLICY eventually_teams_insert_host ON public.eventually_teams
    FOR INSERT TO authenticated WITH CHECK (host_user_id = auth.uid());
DROP POLICY IF EXISTS eventually_teams_update_host_admin ON public.eventually_teams;
CREATE POLICY eventually_teams_update_host_admin ON public.eventually_teams
    FOR UPDATE TO authenticated USING (host_user_id = auth.uid() OR public.is_admin())
    WITH CHECK (host_user_id = auth.uid() OR public.is_admin());
DROP POLICY IF EXISTS eventually_teams_delete_host_admin ON public.eventually_teams;
CREATE POLICY eventually_teams_delete_host_admin ON public.eventually_teams
    FOR DELETE TO authenticated USING (host_user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS eventually_team_members_read ON public.eventually_team_members;
CREATE POLICY eventually_team_members_read ON public.eventually_team_members
    FOR SELECT TO authenticated USING (
        user_id = auth.uid() OR public.is_admin() OR EXISTS (
            SELECT 1 FROM public.eventually_teams t WHERE t.team_id = eventually_team_members.team_id
                AND t.host_user_id = auth.uid()
        ) OR status = 'approved'
    );
DROP POLICY IF EXISTS eventually_team_members_insert_self ON public.eventually_team_members;
CREATE POLICY eventually_team_members_insert_self ON public.eventually_team_members
    FOR INSERT TO authenticated WITH CHECK (
        (user_id = auth.uid() AND (
            status = 'pending' OR (status = 'approved' AND EXISTS (
                SELECT 1 FROM public.eventually_teams t WHERE t.team_id = eventually_team_members.team_id
                    AND t.join_mode = 'open'
            ))
        )) OR EXISTS (
            SELECT 1 FROM public.eventually_teams t WHERE t.team_id = eventually_team_members.team_id
                AND t.host_user_id = auth.uid()
        )
    );
DROP POLICY IF EXISTS eventually_team_members_update_host_admin ON public.eventually_team_members;
CREATE POLICY eventually_team_members_update_host_admin ON public.eventually_team_members
    FOR UPDATE TO authenticated USING (public.is_admin() OR EXISTS (
        SELECT 1 FROM public.eventually_teams t WHERE t.team_id = eventually_team_members.team_id
            AND t.host_user_id = auth.uid()
    )) WITH CHECK (public.is_admin() OR EXISTS (
        SELECT 1 FROM public.eventually_teams t WHERE t.team_id = eventually_team_members.team_id
            AND t.host_user_id = auth.uid()
    ));
DROP POLICY IF EXISTS eventually_team_members_delete_self_host_admin ON public.eventually_team_members;
CREATE POLICY eventually_team_members_delete_self_host_admin ON public.eventually_team_members
    FOR DELETE TO authenticated USING (user_id = auth.uid() OR public.is_admin() OR EXISTS (
        SELECT 1 FROM public.eventually_teams t WHERE t.team_id = eventually_team_members.team_id
            AND t.host_user_id = auth.uid()
    ));

DROP POLICY IF EXISTS eventually_direct_messages_read_participants ON public.eventually_direct_messages;
CREATE POLICY eventually_direct_messages_read_participants ON public.eventually_direct_messages
    FOR SELECT TO authenticated USING (
        sender_user_id = auth.uid() OR recipient_user_id = auth.uid() OR public.is_admin()
    );
DROP POLICY IF EXISTS eventually_direct_messages_insert_sender ON public.eventually_direct_messages;
CREATE POLICY eventually_direct_messages_insert_sender ON public.eventually_direct_messages
    FOR INSERT TO authenticated WITH CHECK (sender_user_id = auth.uid());
DROP POLICY IF EXISTS eventually_direct_messages_update_recipient ON public.eventually_direct_messages;
CREATE POLICY eventually_direct_messages_update_recipient ON public.eventually_direct_messages
    FOR UPDATE TO authenticated USING (recipient_user_id = auth.uid())
    WITH CHECK (recipient_user_id = auth.uid());

DROP POLICY IF EXISTS eventually_team_messages_read_members ON public.eventually_team_messages;
CREATE POLICY eventually_team_messages_read_members ON public.eventually_team_messages
    FOR SELECT TO authenticated USING (EXISTS (
        SELECT 1 FROM public.eventually_team_members m
        WHERE m.team_id = eventually_team_messages.team_id
          AND m.user_id = auth.uid() AND m.status = 'approved'
    ));
DROP POLICY IF EXISTS eventually_team_messages_insert_members ON public.eventually_team_messages;
CREATE POLICY eventually_team_messages_insert_members ON public.eventually_team_messages
    FOR INSERT TO authenticated WITH CHECK (
        sender_user_id = auth.uid() AND EXISTS (
            SELECT 1 FROM public.eventually_team_members m
            WHERE m.team_id = eventually_team_messages.team_id
              AND m.user_id = auth.uid() AND m.status = 'approved'
        )
    );

DROP POLICY IF EXISTS eventually_achievements_read ON public.eventually_achievements;
CREATE POLICY eventually_achievements_read ON public.eventually_achievements
    FOR SELECT TO authenticated USING (
        user_id = auth.uid() OR public.is_admin() OR EXISTS (
            SELECT 1 FROM public.events e
            WHERE e.event_id = eventually_achievements.event_id AND e.owner_user_id = auth.uid()
        )
    );
DROP POLICY IF EXISTS eventually_achievements_insert_self ON public.eventually_achievements;
CREATE POLICY eventually_achievements_insert_self ON public.eventually_achievements
    FOR INSERT TO authenticated WITH CHECK (
        user_id = auth.uid() AND verification_status = 'pending' AND verified_by IS NULL
    );
DROP POLICY IF EXISTS eventually_achievements_update_self_or_owner ON public.eventually_achievements;
CREATE POLICY eventually_achievements_update_self_or_owner ON public.eventually_achievements
    FOR UPDATE TO authenticated USING (
        (user_id = auth.uid() AND verification_status IN ('pending','rejected')) OR public.is_admin() OR EXISTS (
            SELECT 1 FROM public.events e
            WHERE e.event_id = eventually_achievements.event_id AND e.owner_user_id = auth.uid()
        )
    ) WITH CHECK (
        (user_id = auth.uid() AND verification_status = 'pending' AND verified_by IS NULL) OR public.is_admin() OR EXISTS (
            SELECT 1 FROM public.events e
            WHERE e.event_id = eventually_achievements.event_id AND e.owner_user_id = auth.uid()
        )
    );
DROP POLICY IF EXISTS eventually_achievements_delete_self_admin ON public.eventually_achievements;
CREATE POLICY eventually_achievements_delete_self_admin ON public.eventually_achievements
    FOR DELETE TO authenticated USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS events_read ON public.events;
CREATE POLICY events_read ON public.events
    FOR SELECT TO anon, authenticated
    USING (deleted_at IS NULL AND (status = 'Published' OR owner_user_id = auth.uid() OR public.is_admin()));

DELETE FROM public.events
WHERE event_id IN ('event-0', 'event-1', 'event-2', 'event-3', 'event-4', 'event-5', 'event-6', 'event-7', 'event-8')
  AND owner_user_id IS NULL
  AND contact = 'Demo organiser';

DELETE FROM public.teammates
WHERE (teammate_id, display_name) IN (
    ('amira', 'Amira Tan'),
    ('danial', 'Danial Lim'),
    ('nabila', 'Nabila Roy'),
    ('isaac', 'Isaac Wong')
);
