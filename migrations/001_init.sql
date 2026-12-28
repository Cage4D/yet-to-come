CREATE TABLE repo (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  githubUrl TEXT NOT NULL,
  language TEXT NOT NULL CHECK (language IN ('node', 'python')),
  runner TEXT NOT NULL CHECK (runner IN ('vitest', 'jest', 'node-test', 'pytest')),
  testCommand TEXT,
  isSample INTEGER NOT NULL DEFAULT 0 CHECK (isSample IN (0, 1)),
  isFeatured INTEGER NOT NULL DEFAULT 0 CHECK (isFeatured IN (0, 1)),
  isPublic INTEGER NOT NULL DEFAULT 0 CHECK (isPublic IN (0, 1)),
  nightly INTEGER NOT NULL DEFAULT 0 CHECK (nightly IN (0, 1)),
  checkpointId TEXT,
  presentCommit TEXT,
  pastRef TEXT,
  pastRule TEXT CHECK (pastRule IN ('tag', 'commit_30d', 'first_commit')),
  preparedAt TEXT
) STRICT;
CREATE UNIQUE INDEX repo_one_featured ON repo (isFeatured) WHERE isFeatured = 1;

CREATE TABLE visit (
  id TEXT PRIMARY KEY,
  repoId TEXT NOT NULL REFERENCES repo (id),
  "trigger" TEXT NOT NULL CHECK ("trigger" IN ('judge', 'nightly', 'fix_check')),
  status TEXT NOT NULL CHECK (status IN ('queued', 'forking', 'past', 'present', 'future', 'dating', 'done', 'failed')),
  verdict TEXT CHECK (verdict IN ('breaks', 'safe', 'baseline_failing')),
  futureDate TEXT NOT NULL,
  "commit" TEXT NOT NULL,
  errorCode TEXT,
  visitorHash TEXT, -- salted daily, never a raw address
  createdAt TEXT NOT NULL,
  startedAt TEXT,
  finishedAt TEXT
) STRICT;
CREATE INDEX visit_repo_finished ON visit (repoId, finishedAt);
CREATE INDEX visit_created ON visit (createdAt);

CREATE TABLE ghost_run (
  id TEXT PRIMARY KEY,
  visitId TEXT NOT NULL REFERENCES visit (id) ON DELETE CASCADE,
  ghost TEXT NOT NULL CHECK (ghost IN ('past', 'present', 'future')),
  clockDate TEXT NOT NULL,
  passed INTEGER NOT NULL,
  failed INTEGER NOT NULL,
  skipped INTEGER NOT NULL,
  durationMs INTEGER NOT NULL,
  logTail TEXT NOT NULL,
  UNIQUE (visitId, ghost)
) STRICT;

CREATE TABLE test_result (
  ghostRunId TEXT NOT NULL REFERENCES ghost_run (id) ON DELETE CASCADE,
  testId TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('passed', 'failed', 'skipped')),
  message TEXT,
  file TEXT,
  line INTEGER,
  PRIMARY KEY (ghostRunId, testId)
) STRICT;

CREATE TABLE finding (
  id TEXT PRIMARY KEY,
  repoId TEXT NOT NULL REFERENCES repo (id),
  kind TEXT NOT NULL CHECK (kind IN ('seen', 'scheduled')),
  "key" TEXT NOT NULL,
  title TEXT NOT NULL,
  breaksOn TEXT,
  file TEXT,
  line INTEGER,
  code TEXT,     -- the text of that line
  lineRule TEXT CHECK (lineRule IN ('stack', 'written_date', 'test')),
  message TEXT,
  sourceUrl TEXT,
  state TEXT NOT NULL CHECK (state IN ('new', 'open', 'gone')),
  firstSeenAt TEXT NOT NULL,
  lastSeenAt TEXT NOT NULL,
  UNIQUE (repoId, kind, "key"),
  CHECK (kind <> 'scheduled' OR sourceUrl IS NOT NULL)
) STRICT;

CREATE TABLE fix (
  id TEXT PRIMARY KEY,
  findingId TEXT NOT NULL REFERENCES finding (id),
  status TEXT NOT NULL CHECK (status IN ('drafting', 'proving', 'open', 'needs_human')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 2),
  summary TEXT,
  diff TEXT,
  proofVisitId TEXT REFERENCES visit (id),
  pullRequestUrl TEXT,
  openedBy TEXT CHECK (openedBy IN ('agent', 'hand')),
  createdAt TEXT NOT NULL,
  CHECK (status <> 'open' OR (pullRequestUrl IS NOT NULL AND proofVisitId IS NOT NULL))
) STRICT;

CREATE TABLE visit_event (
  visitId TEXT NOT NULL REFERENCES visit (id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  type TEXT NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY (visitId, seq)
) STRICT;

CREATE TABLE agent_log (
  id TEXT PRIMARY KEY,
  nightOf TEXT NOT NULL,
  repoId TEXT REFERENCES repo (id),
  step TEXT NOT NULL CHECK (step IN ('look', 'visit', 'remember', 'fix', 'prove', 'open')),
  message TEXT NOT NULL,
  createdAt TEXT NOT NULL
) STRICT;
CREATE INDEX agent_log_night ON agent_log (nightOf, createdAt);
