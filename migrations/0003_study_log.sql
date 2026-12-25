CREATE TABLE IF NOT EXISTS "StudyLog" (
  "studyDate" TEXT NOT NULL,
  "wordLower" TEXT NOT NULL COLLATE NOCASE,
  "actionCount" INTEGER NOT NULL DEFAULT 1,
  "firstAt" INTEGER NOT NULL,
  "lastAt" INTEGER NOT NULL,
  PRIMARY KEY ("studyDate", "wordLower")
);

CREATE INDEX IF NOT EXISTS "StudyLog_studyDate_idx"
  ON "StudyLog" ("studyDate", "wordLower");

-- 无损回填既有学习记录的首日与最近日（同日自动去重）
INSERT OR IGNORE INTO "StudyLog" ("studyDate", "wordLower", "actionCount", "firstAt", "lastAt")
SELECT strftime('%Y-%m-%d', ("createdAt" + 28800000) / 1000, 'unixepoch'),
       "wordLower", 1, "createdAt", "createdAt"
FROM "WordMemory";

INSERT OR IGNORE INTO "StudyLog" ("studyDate", "wordLower", "actionCount", "firstAt", "lastAt")
SELECT strftime('%Y-%m-%d', ("updatedAt" + 28800000) / 1000, 'unixepoch'),
       "wordLower", 1, "updatedAt", "updatedAt"
FROM "WordMemory";
