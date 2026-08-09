import { and, asc, count, desc, eq, gte, isNull, like } from "drizzle-orm";
import { z } from "zod";
import { PAGE_SIZE } from "~/common/constants";
import { p, t } from "../common/trpc";
import {
  Book,
  Cognate,
  DoneWord,
  Phrase,
  Sentence,
  StarBook,
  Synonym,
  Translation,
  Word,
} from "../db/schema";

const pageInput = z.object({
  bookSlug: z.string().min(1),
  cursor: z.number().int().nonnegative().default(0),
});
const wordInput = z.object({ wordSlug: z.string().min(1) });
const bookInput = z.object({ bookSlug: z.string().min(1) });
const nextCursor = (length: number, cursor: number) =>
  length === PAGE_SIZE ? cursor + 1 : undefined;

const getAllBooks = p.public.query(async ({ ctx: { db } }) => {
  const allBooks = await db
    .select({
      id: Book.id,
      slug: Book.slug,
      cover: Book.cover,
      name: Book.name,
      wordsCount: count(Word.id),
    })
    .from(Book)
    .leftJoin(Word, eq(Word.bookSlug, Book.slug))
    .groupBy(Book.id)
    .orderBy(asc(Book.id));
  return { allBooks };
});

const getBookDetail = p.public
  .input(bookInput)
  .query(async ({ ctx: { db }, input: { bookSlug } }) => {
    const [bookDetail] = await db
      .select()
      .from(Book)
      .where(eq(Book.slug, bookSlug))
      .limit(1);
    return { bookDetail };
  });

const getWordsOfBook = p.public
  .input(pageInput)
  .query(async ({ ctx: { db }, input: { bookSlug, cursor } }) => {
    const wordsOfBook = await db
      .select({ Word })
      .from(Word)
      .where(eq(Word.bookSlug, bookSlug))
      .orderBy(asc(Word.id))
      .limit(PAGE_SIZE)
      .offset(PAGE_SIZE * cursor);
    return { wordsOfBook, nextCursor: nextCursor(wordsOfBook.length, cursor) };
  });

const getDoneWordsOfBook = p.public
  .input(pageInput)
  .query(async ({ ctx: { db }, input: { bookSlug, cursor } }) => {
    const doneWordsOfBook = await db
      .select({ Word })
      .from(Word)
      .innerJoin(DoneWord, eq(DoneWord.wordSlug, Word.slug))
      .where(eq(Word.bookSlug, bookSlug))
      .orderBy(asc(Word.id))
      .limit(PAGE_SIZE)
      .offset(PAGE_SIZE * cursor);
    return {
      doneWordsOfBook,
      nextCursor: nextCursor(doneWordsOfBook.length, cursor),
    };
  });

const getUnDoneWordsOfBook = p.public
  .input(pageInput)
  .query(async ({ ctx: { db }, input: { bookSlug, cursor } }) => {
    const unDoneWordsOfBook = await db
      .select({ Word })
      .from(Word)
      .leftJoin(DoneWord, eq(DoneWord.wordSlug, Word.slug))
      .where(and(eq(Word.bookSlug, bookSlug), isNull(DoneWord.wordSlug)))
      .orderBy(asc(Word.id))
      .limit(PAGE_SIZE)
      .offset(PAGE_SIZE * cursor);
    return {
      unDoneWordsOfBook,
      nextCursor: nextCursor(unDoneWordsOfBook.length, cursor),
    };
  });

const getWordsOfKeyword = p.public
  .input(
    z.object({
      keyword: z.string(),
      cursor: z.number().int().nonnegative().default(0),
    }),
  )
  .query(async ({ ctx: { db }, input: { keyword, cursor } }) => {
    const normalized = keyword.trim().toLowerCase().slice(0, 40);
    if (!normalized) return { wordsOfKeyword: [], nextCursor: undefined };
    const wordsOfKeyword = await db
      .select({ Word, Book })
      .from(Word)
      .innerJoin(Book, eq(Book.slug, Word.bookSlug))
      .where(like(Word.word, `%${normalized}%`))
      .orderBy(asc(Word.word), asc(Word.id))
      .limit(PAGE_SIZE)
      .offset(PAGE_SIZE * cursor);
    return {
      wordsOfKeyword,
      nextCursor: nextCursor(wordsOfKeyword.length, cursor),
    };
  });

const getWordDetail = p.public
  .input(wordInput)
  .query(async ({ ctx: { db }, input: { wordSlug } }) => {
    const [wordDetail] = await db
      .select({ Word, Book })
      .from(Word)
      .innerJoin(Book, eq(Book.slug, Word.bookSlug))
      .where(eq(Word.slug, wordSlug))
      .limit(1);
    return { wordDetail };
  });

const getWordCognates = p.public
  .input(wordInput)
  .query(async ({ ctx: { db }, input: { wordSlug } }) => ({
    wordCognates: await db
      .select()
      .from(Cognate)
      .where(eq(Cognate.wordSlug, wordSlug)),
  }));

const getWordPhrases = p.public
  .input(wordInput)
  .query(async ({ ctx: { db }, input: { wordSlug } }) => ({
    wordPhrases: await db
      .select()
      .from(Phrase)
      .where(eq(Phrase.wordSlug, wordSlug)),
  }));

const getWordSentences = p.public
  .input(wordInput)
  .query(async ({ ctx: { db }, input: { wordSlug } }) => ({
    wordSentences: await db
      .select()
      .from(Sentence)
      .where(eq(Sentence.wordSlug, wordSlug)),
  }));

const getWordSynonyms = p.public
  .input(wordInput)
  .query(async ({ ctx: { db }, input: { wordSlug } }) => ({
    wordSynonyms: await db
      .select()
      .from(Synonym)
      .where(eq(Synonym.wordSlug, wordSlug)),
  }));

const getWordTranslations = p.public
  .input(wordInput)
  .query(async ({ ctx: { db }, input: { wordSlug } }) => ({
    wordTranslations: await db
      .select()
      .from(Translation)
      .where(eq(Translation.wordSlug, wordSlug)),
  }));

const getIsWordDone = p.public
  .input(wordInput)
  .query(async ({ ctx: { db }, input: { wordSlug } }) => {
    const [item] = await db
      .select({ wordSlug: DoneWord.wordSlug })
      .from(DoneWord)
      .where(eq(DoneWord.wordSlug, wordSlug))
      .limit(1);
    return { isWordDone: Boolean(item) };
  });

const getStarBooks = p.public.query(async ({ ctx: { db } }) => {
  const items = await db
    .select({ bookSlug: StarBook.bookSlug })
    .from(StarBook)
    .orderBy(desc(StarBook.updatedAt));
  return { starBooks: items.map(({ bookSlug }) => bookSlug) };
});

const getStudyCalendar = p.public.query(async ({ ctx: { db } }) => {
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - 6);
  const studyCalendar = await db
    .select({ wordSlug: DoneWord.wordSlug, updatedAt: DoneWord.updatedAt })
    .from(DoneWord)
    .where(gte(DoneWord.updatedAt, cutoff))
    .orderBy(asc(DoneWord.updatedAt));
  return { studyCalendar };
});

const doneWord = p.public
  .input(wordInput)
  .mutation(async ({ ctx: { db }, input: { wordSlug } }) => {
    await db
      .insert(DoneWord)
      .values({ wordSlug })
      .onConflictDoUpdate({
        target: DoneWord.wordSlug,
        set: { updatedAt: new Date() },
      });
  });

const unDoneWord = p.public
  .input(wordInput)
  .mutation(async ({ ctx: { db }, input: { wordSlug } }) => {
    await db.delete(DoneWord).where(eq(DoneWord.wordSlug, wordSlug));
  });

const starBook = p.public
  .input(bookInput)
  .mutation(async ({ ctx: { db }, input: { bookSlug } }) => {
    await db
      .insert(StarBook)
      .values({ bookSlug })
      .onConflictDoUpdate({
        target: StarBook.bookSlug,
        set: { updatedAt: new Date() },
      });
  });

const unStarBook = p.public
  .input(bookInput)
  .mutation(async ({ ctx: { db }, input: { bookSlug } }) => {
    await db.delete(StarBook).where(eq(StarBook.bookSlug, bookSlug));
  });

const loader = t.router({
  getAllBooks,
  getBookDetail,
  getWordsOfBook,
  getDoneWordsOfBook,
  getUnDoneWordsOfBook,
  getWordsOfKeyword,
  getWordDetail,
  getWordCognates,
  getWordPhrases,
  getWordSentences,
  getWordSynonyms,
  getWordTranslations,
  getIsWordDone,
  getStarBooks,
  getStudyCalendar,
});

const action = t.router({ doneWord, unDoneWord, starBook, unStarBook });

export const appRouter = t.router({ loader, action });
export type AppRouter = typeof appRouter;
