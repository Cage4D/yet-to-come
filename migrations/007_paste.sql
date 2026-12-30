-- A public project a visitor pasted a link to. Each paste gets its own row, so its results can't mix with anyone else's.
ALTER TABLE repo ADD COLUMN isPasted INTEGER NOT NULL DEFAULT 0 CHECK (isPasted IN (0, 1));
ALTER TABLE visit ADD COLUMN ghostMs INTEGER; -- how long its small computers existed, which is what costs money
ALTER TABLE visit ADD COLUMN why TEXT; -- why a pasted project couldn't be checked. Untrusted text
ALTER TABLE visit ADD COLUMN madeWay INTEGER NOT NULL DEFAULT 0; -- it was stopped once for a listed project, and started again
-- Pasting is off until its row here says 'on'.
CREATE TABLE setting (name TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
-- Every link we look up on GitHub, so nobody can use up what GitHub lets us ask.
CREATE TABLE paste_try (visitorHash TEXT NOT NULL, createdAt TEXT NOT NULL) STRICT;
