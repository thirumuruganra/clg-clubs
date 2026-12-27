-- Drop two users columns that the app no longer uses.
--
-- RUN THIS ON PRODUCTION AFTER THE NEW CODE IS LIVE. The old version loads
-- these columns with every user, so dropping them while it still runs breaks
-- login and every logged-in request. The new version works with or without
-- them, so there is no hurry.
--
-- ROLLING BACK to the older code after this needs the columns back FIRST:
--   ALTER TABLE users ADD COLUMN IF NOT EXISTS joined_clubs TEXT, ADD COLUMN IF NOT EXISTS google_token TEXT;
-- Empty columns are enough for the older code to run.
--
-- WHAT IS LOST, for good:
--   joined_clubs  A copy of each student's club names. Current memberships are
--                 in club_members and are not touched. A name stored here
--                 without a club_members row is lost, and so is the old name
--                 of a club that was renamed. The profile page already shows
--                 current memberships only.
--   google_token  Every login sets this to empty. Only users who have not
--                 logged in since that began can still have an old token here,
--                 which is a secret that is better gone.
-- Back up first if you may want the club names: heroku pg:backups:capture -a <app>
--
-- Safe to run twice. All or nothing: the last line of output is COMMIT when it
-- worked. ROLLBACK means nothing changed, so just run it again. If a long query
-- holds the users table, this gives up after 5 seconds instead of blocking the app.
--
-- Usage: heroku pg:psql -a <app> -f backend/migrations/003_drop_unused_columns.sql
--    or: psql "$DATABASE_URL" -f backend/migrations/003_drop_unused_columns.sql

BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE users
    DROP COLUMN IF EXISTS joined_clubs,
    DROP COLUMN IF EXISTS google_token;

COMMIT;
