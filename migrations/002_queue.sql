-- What each visit found, as it was then. The finding table keeps only the latest for a project.
CREATE TABLE visit_finding (
  visitId TEXT NOT NULL REFERENCES visit (id) ON DELETE CASCADE,
  findingId TEXT NOT NULL REFERENCES finding (id),
  place INTEGER NOT NULL, -- 0 is the earliest
  title TEXT NOT NULL,
  message TEXT,
  breaksOn TEXT,
  file TEXT,
  line INTEGER,
  code TEXT,
  lineRule TEXT CHECK (lineRule IN ('stack', 'written_date', 'test')),
  PRIMARY KEY (visitId, findingId)
) STRICT;
-- Findings saved before this table existed, matched to the visit that was running when they were last seen.
INSERT INTO visit_finding
SELECT v.id, f.id, row_number() OVER (PARTITION BY v.id ORDER BY coalesce(f.breaksOn, '9'), f.rowid) - 1, f.title, f.message, f.breaksOn, f.file, f.line, f.code, f.lineRule
FROM visit v JOIN finding f ON f.repoId = v.repoId AND f.kind = 'seen' AND f.lastSeenAt BETWEEN v.startedAt AND v.finishedAt
WHERE v.verdict = 'breaks';

-- One job at a time, across the worker and the commands.
CREATE TABLE job_lock (id INTEGER PRIMARY KEY CHECK (id = 1), holder TEXT NOT NULL, until INTEGER NOT NULL) STRICT;
CREATE TABLE worker (id INTEGER PRIMARY KEY CHECK (id = 1), seenAt INTEGER NOT NULL) STRICT;
-- Yesterday's salt is deleted, so old visitor hashes can't be matched to an address.
CREATE TABLE visitor_salt (day TEXT PRIMARY KEY, salt TEXT NOT NULL) STRICT;
