import { z } from "zod";
import { ListTabType } from "~/common/types";
import { p, t } from "../common/trpc";
import {
  getBooksWithProgress,
  getStudyStats,
  getWordBundle,
  getWordsPage,
  reviewWordState,
  searchWords,
  setBookStarState,
  setStarBooksBatch,
  setWordDoneState,
} from "../queries";

const wordInput = z.object({ wordSlug: z.string().min(1) });
const bookInput = z.object({ bookSlug: z.string().min(1) });

const loader = t.router({
  getBooksWithProgress: p.public.query(({ ctx }) =>
    getBooksWithProgress(ctx.d1, ctx.executionCtx),
  ),
  getWordsPage: p.public
    .input(
      z.object({
        bookSlug: z.string().min(1),
        tab: z.nativeEnum(ListTabType).default(ListTabType.ALL),
        dueScope: z.enum(["book", "all"]).default("book"),
        cursor: z.number().int().nonnegative().nullish(),
        dueBeforeMs: z.number().int().positive().optional(),
      }),
    )
    .query(({ ctx, input }) =>
      getWordsPage(ctx.d1, {
        bookSlug: input.bookSlug,
        tab: input.tab,
        dueScope: input.dueScope,
        afterId: input.cursor ?? 0,
        dueBeforeMs: input.dueBeforeMs,
      }),
    ),
  getWordBundle: p.public
    .input(wordInput)
    .query(({ ctx, input }) =>
      getWordBundle(ctx.d1, input.wordSlug, ctx.executionCtx),
    ),
  searchWords: p.public
    .input(
      z.object({
        keyword: z.string(),
        bookSlug: z.string().optional(),
        scope: z.enum(["book", "all"]).default("book"),
        cursor: z.number().int().nonnegative().nullish(),
      }),
    )
    .query(({ ctx, input }) =>
      searchWords(ctx.d1, {
        ...input,
        cursor: input.cursor ?? 0,
      }),
    ),
  getStudyStats: p.public.query(({ ctx }) => getStudyStats(ctx.d1)),
});

const action = t.router({
  setWordDone: p.public
    .input(
      z.object({
        wordSlug: z.string().min(1),
        done: z.boolean(),
        durationSec: z.number().int().min(0).max(300).optional(),
      }),
    )
    .mutation(({ ctx, input }) =>
      setWordDoneState(ctx.d1, input.wordSlug, input.done, input.durationSec),
    ),
  reviewWord: p.public
    .input(
      z.object({
        word: z.string().trim().min(1),
        wordSlug: z.string().trim().min(1).optional(),
        grade: z.enum(["again", "hard", "good"]),
        durationSec: z.number().int().min(0).max(300).optional(),
      }),
    )
    .mutation(({ ctx, input }) =>
      reviewWordState(ctx.d1, {
        word: input.word,
        wordSlug: input.wordSlug,
        grade: input.grade,
        durationSec: input.durationSec,
      }),
    ),
  starBook: p.public
    .input(bookInput)
    .mutation(({ ctx, input }) => setBookStarState(ctx.d1, input.bookSlug, true)),
  unStarBook: p.public
    .input(bookInput)
    .mutation(({ ctx, input }) =>
      setBookStarState(ctx.d1, input.bookSlug, false),
    ),
  setStarBooks: p.public
    .input(z.object({ bookSlugs: z.array(z.string().trim().min(1)).max(100) }))
    .mutation(({ ctx, input }) => setStarBooksBatch(ctx.d1, input.bookSlugs)),
});

export const appRouter = t.router({ loader, action });
export type AppRouter = typeof appRouter;
