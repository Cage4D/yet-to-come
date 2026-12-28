-- So each line of the agent's log can point at the visit or page it came from.
ALTER TABLE agent_log ADD COLUMN visitId TEXT REFERENCES visit (id);
ALTER TABLE agent_log ADD COLUMN url TEXT;
ALTER TABLE agent_log ADD COLUMN found INTEGER NOT NULL DEFAULT 0; -- new failures, on the "remember" line
-- Who wrote the change. Every fix saved so far was written by Claude Code, through "pnpm ytc fix".
ALTER TABLE fix ADD COLUMN writtenBy TEXT CHECK (writtenBy IN ('agent', 'hand'));
UPDATE fix SET writtenBy = 'agent';
