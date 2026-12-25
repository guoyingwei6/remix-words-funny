-- Incremental migration: Word Atlas metadata/pack pointers and FSRS WordMemory state.
-- Existing dictionary and user progress tables are preserved untouched.

CREATE TABLE IF NOT EXISTS "WordAtlas" (
  "wordLower" TEXT PRIMARY KEY COLLATE NOCASE,
  "atlasId" TEXT NOT NULL UNIQUE,
  "cefr" TEXT NOT NULL DEFAULT '',
  "topic" TEXT NOT NULL DEFAULT '',
  "tip" TEXT NOT NULL DEFAULT '',
  "ex1En" TEXT NOT NULL DEFAULT '',
  "ex1Zh" TEXT NOT NULL DEFAULT '',
  "ex2En" TEXT NOT NULL DEFAULT '',
  "ex2Zh" TEXT NOT NULL DEFAULT '',
  "imgPack" INTEGER NOT NULL DEFAULT -1,
  "imgOffset" INTEGER NOT NULL DEFAULT 0,
  "imgLength" INTEGER NOT NULL DEFAULT 0,
  "ex1Pack" INTEGER NOT NULL DEFAULT -1,
  "ex1Offset" INTEGER NOT NULL DEFAULT 0,
  "ex1Length" INTEGER NOT NULL DEFAULT 0,
  "ex2Pack" INTEGER NOT NULL DEFAULT -1,
  "ex2Offset" INTEGER NOT NULL DEFAULT 0,
  "ex2Length" INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS "WordMemory" (
  "wordLower" TEXT PRIMARY KEY COLLATE NOCASE,
  "status" TEXT NOT NULL,
  "dueAt" INTEGER NOT NULL,
  "stability" REAL NOT NULL,
  "difficulty" REAL NOT NULL,
  "elapsedDays" INTEGER NOT NULL DEFAULT 0,
  "scheduledDays" INTEGER NOT NULL DEFAULT 0,
  "reps" INTEGER NOT NULL DEFAULT 0,
  "lapses" INTEGER NOT NULL DEFAULT 0,
  "fsrsState" INTEGER NOT NULL DEFAULT 0,
  "lastReviewAt" INTEGER,
  "createdAt" INTEGER NOT NULL,
  "updatedAt" INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS "WordMemory_status_due_idx" ON "WordMemory" ("status", "dueAt");
CREATE INDEX IF NOT EXISTS "WordMemory_updatedAt_idx" ON "WordMemory" ("updatedAt");

-- Lossless backfill from existing DoneWord records.
INSERT OR IGNORE INTO "WordMemory" (
  "wordLower", "status", "dueAt", "stability", "difficulty",
  "elapsedDays", "scheduledDays", "reps", "lapses", "fsrsState",
  "lastReviewAt", "createdAt", "updatedAt"
)
SELECT LOWER(TRIM(w."word")) AS wl, 'mastered', MAX(dw."updatedAt"), 30.0, 5.0,
       0, 30, 1, 0, 2, MAX(dw."updatedAt"), MIN(dw."createdAt"), MAX(dw."updatedAt")
FROM "DoneWord" dw
INNER JOIN "Word" w ON w."slug" = dw."wordSlug"
WHERE TRIM(w."word") != ''
GROUP BY wl;
