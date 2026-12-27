-- One club per admin: a unique constraint on clubs.admin_id.
--
-- create_all() cannot help: it never adds a constraint to an existing table.
-- The new code runs with or without it, but until it is added two requests at
-- once can still give one admin two clubs.
--
-- If an admin already owns more than one club, this fails and changes nothing.
-- List them first; decide which club each keeps before running this:
--   SELECT admin_id, count(*), string_agg(name || ' (' || id || ')', ', ') FROM clubs
--   GROUP BY admin_id HAVING count(*) > 1;
--
-- Safe to run twice. All or nothing: the last line of output is COMMIT when it
-- worked. ROLLBACK means nothing changed. If a long query holds the clubs table,
-- this gives up after 5 seconds instead of blocking the app; just run it again.
--
-- The name matches the one create_all() gives, so a migrated database and a
-- fresh one end up identical.
--
-- Usage: heroku pg:psql -a <app> -f backend/migrations/005_one_club_per_admin.sql
--    or: psql "$DATABASE_URL" -f backend/migrations/005_one_club_per_admin.sql

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conrelid = 'clubs'::regclass AND conname = 'clubs_admin_id_key'
    ) THEN
        ALTER TABLE clubs ADD CONSTRAINT clubs_admin_id_key UNIQUE (admin_id);
    END IF;
END $$;

COMMIT;
