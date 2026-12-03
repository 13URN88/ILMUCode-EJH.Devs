-- Extra demo events from the UI/UX branch (previously hard-coded in data.js).
-- Events now come from Supabase, so run this once in the SQL Editor AFTER
-- supabase_setup.sql and supabase_demo_profiles.sql. Safe to re-run: events
-- whose title already exists are skipped. Dates are relative to today.

INSERT INTO public.events (
    event_id, title, description, campus_code, category_name, event_date,
    registration_deadline, event_time, venue, association, capacity, occupied,
    fee, eligibility, contact, status, owner_user_id, organiser_name
)
SELECT gen_random_uuid(), v.title, v.description, v.campus_code, v.category_name,
       current_date + v.days,
       current_date + GREATEST(v.days - 1, 0),
       v.event_time::time, v.venue, v.association, v.capacity, v.occupied,
       0, 'All Malaysian university students', 'Demo organiser', 'Published',
       '00000000-0000-0000-0000-000000000002', v.association
FROM (VALUES
    ('AI Study Jam', 'UKM', 'Technology', 6, 'FTSM Learning Lab', 'Hands-on session covering practical machine learning notebooks for beginners.', 'Tech Society', '13:00', 60, 22),
    ('UKM Debate Open Night', 'UKM', 'Community', 9, 'Dewan Seri Bendahara', 'Watch competitive debates and join the open floor round with student judges.', 'Debate Union', '17:30', 70, 25),
    ('Penang Data Bootcamp', 'USM', 'Technology', 6, 'USM Computing Lab', 'A one-day sprint through spreadsheets, Python basics and a mini dashboard build.', 'Data Science Club', '09:00', 45, 30),
    ('USM Campus Film Night', 'USM', 'Culture', 11, 'Padang Kawad', 'Outdoor screening of student short films followed by a Q&A with the directors.', 'Film Society', '20:00', 150, 90),
    ('Petroleum Tech Talk', 'UTP', 'Career', 8, 'UTP Auditorium', 'Industry engineers share graduate pathways and review student resumes on the spot.', 'Career Centre', '14:00', 90, 41),
    ('UTP Sustainability Walk', 'UTP', 'Community', 13, 'UTP Green Loop', 'A guided campus walk mapping energy use and collecting tree health data.', 'Green Campus Society', '08:30', 35, 12),
    ('Johor Startup Night', 'UTM', 'Career', 13, 'UTM Innovation Hub', 'Founders from Johor pitch internships and part-time roles to student teams.', 'Entrepreneurship Club', '18:00', 80, 33),
    ('UTM Futsal Friendly', 'UTM', 'Sports', 4, 'Sports Complex Court 2', 'Casual mixed-university futsal matches, all skill levels welcome.', 'Futsal Club', '16:00', 40, 28),
    ('Borneo Research Symposium', 'UNIMAS', 'Research', 9, 'UNIMAS Conference Hall', 'Student posters on biodiversity, heritage and community research across Borneo.', 'Research Society', '09:30', 120, 55),
    ('Sarawak Cultural Craft Workshop', 'UNIMAS', 'Culture', 15, 'DeTAR Putra Foyer', 'Learn traditional beadwork and weaving techniques from local student artisans.', 'Student Arts Collective', '10:00', 40, 16),
    ('Sabah Beach Cleanup', 'UMS', 'Community', 4, 'UMS Beachfront', 'Join a morning cleanup dive and coastal survey with equipment provided.', 'Marine Society', '07:30', 60, 44),
    ('UM Tech Futures Fair', 'UM', 'Career', 7, 'Dewan Tunku Canselor', 'Meet employers from across Malaysia and join same-day interview slots.', 'Career Development Club', '10:00', 200, 120),
    ('UM Open Mic Evening', 'UM', 'Culture', 10, 'Faculty of Arts Lawn', 'Poetry, music and stand-up from student performers under the evening lights.', 'Arts Club', '19:00', 90, 47)
) AS v(title, campus_code, category_name, days, venue, description, association, event_time, capacity, occupied)
WHERE NOT EXISTS (SELECT 1 FROM public.events e WHERE e.title = v.title);
