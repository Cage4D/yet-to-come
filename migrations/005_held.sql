-- A held project is left out of the whole public site until its maintainers have been told what we saw.
ALTER TABLE repo ADD COLUMN isHeld INTEGER NOT NULL DEFAULT 0;
