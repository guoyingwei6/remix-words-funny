import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

const timestamps = {
  createdAt: integer("createdAt", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updatedAt", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
};

export const Book = sqliteTable("Book", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  cover: text("cover").notNull(),
  ...timestamps,
});

export const Word = sqliteTable(
  "Word",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    bookSlug: text("bookSlug")
      .notNull()
      .references(() => Book.slug),
    slug: text("slug").notNull().unique(),
    word: text("word").notNull(),
    usPronounce: text("usPronounce").notNull().default(""),
    ukPronounce: text("ukPronounce").notNull().default(""),
    remember: text("remember").notNull().default(""),
    ...timestamps,
  },
  (table) => [
    index("Word_bookSlug_idx").on(table.bookSlug, table.id),
    index("Word_word_idx").on(table.word),
  ],
);

const wordContentColumns = () => ({
  id: integer("id").primaryKey({ autoIncrement: true }),
  wordSlug: text("wordSlug")
    .notNull()
    .references(() => Word.slug),
  content: text("content").notNull().default(""),
  transCn: text("transCn").notNull().default(""),
  ...timestamps,
});

const wordPosContentColumns = () => ({
  ...wordContentColumns(),
  pos: text("pos").notNull().default(""),
});

export const Cognate = sqliteTable(
  "Cognate",
  wordPosContentColumns(),
  (table) => [index("Cognate_wordSlug_idx").on(table.wordSlug)],
);

export const Phrase = sqliteTable(
  "Phrase",
  wordContentColumns(),
  (table) => [index("Phrase_wordSlug_idx").on(table.wordSlug)],
);

export const Sentence = sqliteTable(
  "Sentence",
  wordContentColumns(),
  (table) => [index("Sentence_wordSlug_idx").on(table.wordSlug)],
);

export const Synonym = sqliteTable(
  "Synonym",
  wordPosContentColumns(),
  (table) => [index("Synonym_wordSlug_idx").on(table.wordSlug)],
);

export const Translation = sqliteTable(
  "Translation",
  {
    ...wordContentColumns(),
    pos: text("pos").notNull().default(""),
    transEn: text("transEn").notNull().default(""),
  },
  (table) => [index("Translation_wordSlug_idx").on(table.wordSlug)],
);

export const StarBook = sqliteTable("StarBook", {
  bookSlug: text("bookSlug")
    .primaryKey()
    .references(() => Book.slug),
  ...timestamps,
});

export const DoneWord = sqliteTable("DoneWord", {
  wordSlug: text("wordSlug")
    .primaryKey()
    .references(() => Word.slug),
  ...timestamps,
});
