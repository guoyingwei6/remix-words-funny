ALTER TABLE "StudyLog" ADD COLUMN "isNew" INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS "StudyLog_wordLower_idx"
  ON "StudyLog" ("wordLower", "studyDate");

UPDATE "StudyLog"
SET "isNew" = CASE
  WHEN "studyDate" = (
    SELECT MIN(s2."studyDate")
    FROM "StudyLog" s2
    WHERE s2."wordLower" = "StudyLog"."wordLower" COLLATE NOCASE
  ) THEN 1
  ELSE 0
END;

CREATE TABLE IF NOT EXISTS "StudyDaily" (
  "studyDate" TEXT NOT NULL PRIMARY KEY,
  "durationSec" INTEGER NOT NULL DEFAULT 0,
  "updatedAt" INTEGER NOT NULL
);
