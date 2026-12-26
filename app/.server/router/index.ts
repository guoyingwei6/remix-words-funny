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
  undoWordAction,
} from "../queries";

const wordInput = z.object({ wordSlug: z.string().min(1) });
const bookInput = z.object({ bookSlug: z.string().min(1) });
const wordUndoPayloadSchema = z.object({
  wordLower: z.string().trim().min(1),
  studyDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  appliedDurationSec: z.number().int().min(0).max(300),
  afterHasStudyLog: z.boolean(),
  expectedAfter: z.discriminatedUnion("exists", [
    z.object({
      exists: z.literal(true),
      status: z.enum(["review", "mastered"]),
      updatedAt: z.number().int(),
      reps: z.number().int().nonnegative(),
    }),
    z.object({
      exists: z.literal(false),
    }),
  ]),
  prevMemoryRow: z
    .object({
      status: z.enum(["review", "mastered"]),
      dueAt: z.number().finite(),
      stability: z.number().finite(),
      difficulty: z.number().finite(),
      elapsedDays: z.number().int().nonnegative(),
      scheduledDays: z.number().int().nonnegative(),
      reps: z.number().int().nonnegative(),
      lapses: z.number().int().nonnegative(),
      fsrsState: z.number().int().nonnegative(),
      lastReviewAt: z.number().finite().nullable(),
      createdAt: z.number().int(),
      updatedAt: z.number().int(),
    })
    .nullable(),
  prevStudyLogRow: z
    .object({
      actionCount: z.number().int().nonnegative(),
      reviewCount: z.number().int().nonnegative(),
      isNew: z.number().int().min(0).max(1),
      firstAt: z.number().int(),
      lastAt: z.number().int(),
    })
    .nullable(),
});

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
  undoWord: p.public
    .input(wordUndoPayloadSchema)
    .mutation(({ ctx, input }) => undoWordAction(ctx.d1, input)),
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
