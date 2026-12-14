CREATE TABLE vocabulary (
  word TEXT PRIMARY KEY NOT NULL,
  imported INTEGER NOT NULL DEFAULT 0 CHECK (imported IN (0, 1)),
  known INTEGER NOT NULL CHECK (known IN (0, 1))
);
