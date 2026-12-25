ALTER TABLE "StudyLog" ADD COLUMN "reviewCount" INTEGER NOT NULL DEFAULT 1;

-- 修复 0003 同日回填可能丢失较晚 lastAt 与动作次数的问题（幂等，重复执行不累加）
UPDATE "StudyLog"
SET
  "firstAt" = MIN(
    "StudyLog"."firstAt",
    COALESCE(
      CASE
        WHEN strftime('%Y-%m-%d', (m."createdAt" + 28800000) / 1000, 'unixepoch') = "StudyLog"."studyDate"
          THEN m."createdAt"
      END,
      "StudyLog"."firstAt"
    ),
    COALESCE(
      CASE
        WHEN strftime('%Y-%m-%d', (m."updatedAt" + 28800000) / 1000, 'unixepoch') = "StudyLog"."studyDate"
          THEN m."updatedAt"
      END,
      "StudyLog"."firstAt"
    )
  ),
  "lastAt" = MAX(
    "StudyLog"."lastAt",
    COALESCE(
      CASE
        WHEN strftime('%Y-%m-%d', (m."createdAt" + 28800000) / 1000, 'unixepoch') = "StudyLog"."studyDate"
          THEN m."createdAt"
      END,
      "StudyLog"."lastAt"
    ),
    COALESCE(
      CASE
        WHEN strftime('%Y-%m-%d', (m."updatedAt" + 28800000) / 1000, 'unixepoch') = "StudyLog"."studyDate"
          THEN m."updatedAt"
      END,
      "StudyLog"."lastAt"
    )
  ),
  "actionCount" = CASE
    WHEN m."createdAt" != m."updatedAt"
      AND strftime('%Y-%m-%d', (m."createdAt" + 28800000) / 1000, 'unixepoch') = "StudyLog"."studyDate"
      AND strftime('%Y-%m-%d', (m."updatedAt" + 28800000) / 1000, 'unixepoch') = "StudyLog"."studyDate"
      THEN MAX("StudyLog"."actionCount", 2)
    ELSE "StudyLog"."actionCount"
  END
FROM "WordMemory" AS m
WHERE m."wordLower" = "StudyLog"."wordLower" COLLATE NOCASE
  AND (
    strftime('%Y-%m-%d', (m."createdAt" + 28800000) / 1000, 'unixepoch') = "StudyLog"."studyDate"
    OR strftime('%Y-%m-%d', (m."updatedAt" + 28800000) / 1000, 'unixepoch') = "StudyLog"."studyDate"
  );
