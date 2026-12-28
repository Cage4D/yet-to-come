-- How a project's tests are run, when the plain way doesn't fit: JSON, see RepoSetup in src/shared/runner.ts.
ALTER TABLE repo ADD COLUMN setup TEXT;
-- Other people's projects that we chose to check. We never write a fix for these.
ALTER TABLE repo ADD COLUMN isOpenSource INTEGER NOT NULL DEFAULT 0 CHECK (isOpenSource IN (0, 1));
