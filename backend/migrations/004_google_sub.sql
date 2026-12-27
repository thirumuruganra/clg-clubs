-- Google account id on users, so a reissued email address can't take over the old account.
--
-- RUN THIS ON PRODUCTION BEFORE MERGING. Merging to main deploys, and the new
-- code reads this column in every query that loads a user, so without it login
-- and every logged-in request fail. create_all() cannot help: it never adds
-- columns to an existing table.
--
-- Safe while the old version is live: it never reads the new column, and it is
-- nullable with no default, so nothing is rewritten. The unique index is built
-- while the table is locked, which is brief for a table this size. If a long
-- query holds the users table, this gives up after 5 seconds instead of
-- blocking the app.
--
-- Safe to run twice. All or nothing: the last line of output is COMMIT when it
-- worked. ROLLBACK means nothing changed, so just run it again.
--
-- The constraint name matches what create_all() makes, so a migrated database
-- and a fresh one end up identical.
--
-- Existing users are bound to their Google account at their next login. If a
-- club mailbox's Google account was deleted and recreated, login is refused
-- until its old id is cleared:
--   UPDATE users SET google_sub = NULL WHERE email = 'club@ssn.edu.in';
--
-- Usage: heroku pg:psql -a <app> -f backend/migrations/004_google_sub.sql
--    or: psql "$DATABASE_URL" -f backend/migrations/004_google_sub.sql

BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE users ADD COLUMN IF NOT EXISTS google_sub VARCHAR(255);

-- ADD CONSTRAINT has no IF NOT EXISTS.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conrelid = 'users'::regclass AND conname = 'users_google_sub_key'
    ) THEN
        ALTER TABLE users ADD CONSTRAINT users_google_sub_key UNIQUE (google_sub);
    END IF;
END $$;

COMMIT;
