-- WordsFunny single-user D1 schema.
-- Static dictionary tables intentionally keep the original table/column names so
-- existing loaders can be migrated without a data reshaping step.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS "Book" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "slug" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "cover" TEXT NOT NULL,
  "createdAt" INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  "updatedAt" INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

CREATE TABLE IF NOT EXISTS "Word" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "bookSlug" TEXT NOT NULL REFERENCES "Book"("slug"),
  "slug" TEXT NOT NULL UNIQUE,
  "word" TEXT NOT NULL,
  "usPronounce" TEXT NOT NULL DEFAULT '',
  "ukPronounce" TEXT NOT NULL DEFAULT '',
  "remember" TEXT NOT NULL DEFAULT '',
  "createdAt" INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  "updatedAt" INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

CREATE TABLE IF NOT EXISTS "Cognate" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "wordSlug" TEXT NOT NULL REFERENCES "Word"("slug"),
  "pos" TEXT NOT NULL DEFAULT '',
  "content" TEXT NOT NULL DEFAULT '',
  "transCn" TEXT NOT NULL DEFAULT '',
  "createdAt" INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  "updatedAt" INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

CREATE TABLE IF NOT EXISTS "Phrase" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "wordSlug" TEXT NOT NULL REFERENCES "Word"("slug"),
  "content" TEXT NOT NULL DEFAULT '',
  "transCn" TEXT NOT NULL DEFAULT '',
  "createdAt" INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  "updatedAt" INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

CREATE TABLE IF NOT EXISTS "Sentence" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "wordSlug" TEXT NOT NULL REFERENCES "Word"("slug"),
  "content" TEXT NOT NULL DEFAULT '',
  "transCn" TEXT NOT NULL DEFAULT '',
  "createdAt" INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  "updatedAt" INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

CREATE TABLE IF NOT EXISTS "Synonym" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "wordSlug" TEXT NOT NULL REFERENCES "Word"("slug"),
  "pos" TEXT NOT NULL DEFAULT '',
  "content" TEXT NOT NULL DEFAULT '',
  "transCn" TEXT NOT NULL DEFAULT '',
  "createdAt" INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  "updatedAt" INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

CREATE TABLE IF NOT EXISTS "Translation" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "wordSlug" TEXT NOT NULL REFERENCES "Word"("slug"),
  "pos" TEXT NOT NULL DEFAULT '',
  "transCn" TEXT NOT NULL DEFAULT '',
  "transEn" TEXT NOT NULL DEFAULT '',
  "createdAt" INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  "updatedAt" INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

-- Per-installation state: one row per book/word, no user table or auth data.
CREATE TABLE IF NOT EXISTS "StarBook" (
  "bookSlug" TEXT PRIMARY KEY REFERENCES "Book"("slug"),
  "createdAt" INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  "updatedAt" INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

CREATE TABLE IF NOT EXISTS "DoneWord" (
  "wordSlug" TEXT PRIMARY KEY REFERENCES "Word"("slug"),
  "createdAt" INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  "updatedAt" INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

CREATE INDEX IF NOT EXISTS "Word_bookSlug_idx" ON "Word" ("bookSlug", "id");
CREATE INDEX IF NOT EXISTS "Word_word_idx" ON "Word" ("word" COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS "Cognate_wordSlug_idx" ON "Cognate" ("wordSlug");
CREATE INDEX IF NOT EXISTS "Phrase_wordSlug_idx" ON "Phrase" ("wordSlug");
CREATE INDEX IF NOT EXISTS "Sentence_wordSlug_idx" ON "Sentence" ("wordSlug");
CREATE INDEX IF NOT EXISTS "Synonym_wordSlug_idx" ON "Synonym" ("wordSlug");
CREATE INDEX IF NOT EXISTS "Translation_wordSlug_idx" ON "Translation" ("wordSlug");
