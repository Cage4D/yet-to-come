-- One row for each time the nightly run starts, so the Ledger can tell a finished night from one that stopped partway.
CREATE TABLE night_run (
  id INTEGER PRIMARY KEY,
  nightOf TEXT NOT NULL,
  startedAt TEXT NOT NULL,
  seenAt TEXT NOT NULL, -- moves while the run is alive
  finishedAt TEXT,
  planned INTEGER NOT NULL
) STRICT;
