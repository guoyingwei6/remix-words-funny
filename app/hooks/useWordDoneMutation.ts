import {
  hashKey,
  useMutation,
  useQueryClient,
  type InfiniteData,
  type Query,
  type QueryKey,
} from "@tanstack/react-query";
import { useSetAtom } from "jotai";
import {
  EMPTY_WORD_MEMORY,
  nextStudyDayStartMs,
  scheduleFsrsReview,
  shanghaiStudyDateKey,
} from "~/common/fsrs";
import { useProgress, type ProgressDelta } from "~/common/progressContext";
import { toastMessageAtom } from "~/common/store";
import { trpcClient } from "~/common/trpc";
import {
  ListTabType,
  type FsrsGrade,
  type ISearchWordsPage,
  type IWordBundle,
  type IWordMemorySnapshot,
  type IWordRow,
  type IWordUndoPayload,
  type IWordsPage,
} from "~/common/types";

type SavedRowPosition = {
  queryKey: QueryKey;
  pageIndex: number;
  index: number;
  row: IWordRow;
};

type SavedSearchRow = {
  queryKey: QueryKey;
  row: IWordRow;
};

type SavedBundleState = {
  queryKey: QueryKey;
  isDone: boolean;
  memory: IWordMemorySnapshot;
};

type OptimisticWordContext = {
  wordLower: string;
  seq: number;
  skippedOptimistic: boolean;
  targetSlugs: Set<string>;
  bookSlugs: string[];
  appliedDelta: ProgressDelta | null;
  predictedMemory: IWordMemorySnapshot | null;
  prevMemory: IWordMemorySnapshot | null;
  deltaNowMs: number;
  todayDoneTrackerDateKey?: string;
  todayDoneAddedWord?: string | null;
  todayDoneAddedDirectOnly?: boolean;
  todayDoneRemovedWord?: string | null;
  todayDoneRemovedDirectOnly?: boolean;
  prevWordRows: SavedRowPosition[];
  prevSearchRows: SavedSearchRow[];
  prevBundles: SavedBundleState[];
};

type UndoOptimisticContext = OptimisticWordContext & {
  prevTrackerWasInWords: boolean;
  prevTrackerWasInDirectOnly: boolean;
  insertedForRollback: Array<{ queryKey: QueryKey; slug: string }>;
};

type WordLatestCacheMeta = {
  rows: SavedRowPosition[];
  bookSlugs: string[];
  currentMemory: IWordMemorySnapshot;
};

const wordOpSeq = new Map<string, number>();
const latestWordCacheMeta = new Map<string, WordLatestCacheMeta>();
const studiedTodayTracker = {
  dateKey: "",
  words: new Set<string>(),
  directOnlyWords: new Set<string>(),
};
let progressSyncSeq = 0;
let progressSyncTimer: number | null = null;
let inFlightProgressMutations = 0;

function mergeSavedRowPositions(
  existing: SavedRowPosition[],
  incoming: SavedRowPosition[],
): SavedRowPosition[] {
  const byKey = new Map<string, SavedRowPosition>();
  for (const entry of existing) {
    byKey.set(`${hashKey(entry.queryKey)}:${entry.row.slug}`, entry);
  }
  for (const entry of incoming) {
    byKey.set(`${hashKey(entry.queryKey)}:${entry.row.slug}`, entry);
  }
  return [...byKey.values()];
}

function saveLatestWordCacheMeta(
  wordLower: string,
  rows: SavedRowPosition[],
  bookSlugs: string[],
  currentMemory: IWordMemorySnapshot,
) {
  const key = normalizeWord(wordLower);
  const existing = latestWordCacheMeta.get(key);
  latestWordCacheMeta.set(key, {
    rows: mergeSavedRowPositions(existing?.rows ?? [], rows),
    bookSlugs: [...new Set([...(existing?.bookSlugs ?? []), ...bookSlugs])],
    currentMemory,
  });
}

function collectWordRowPositions(
  queryClient: ReturnType<typeof useQueryClient>,
  wordLower: string,
): SavedRowPosition[] {
  const rows: SavedRowPosition[] = [];
  const wordsEntries = queryClient.getQueriesData<InfiniteData<IWordsPage>>(
    trpcClient.loader.getWordsPage.pathFilter(),
  );
  for (const [key, data] of wordsEntries) {
    if (!data) continue;
    data.pages.forEach((page, pageIndex) => {
      page.items.forEach((row, index) => {
        if (normalizeWord(row.word) === wordLower) {
          rows.push({ queryKey: key, pageIndex, index, row });
        }
      });
    });
  }
  return rows;
}

function ensureTrackerDay(nowMs: number): string {
  const todayKey = shanghaiStudyDateKey(nowMs);
  if (studiedTodayTracker.dateKey !== todayKey) {
    studiedTodayTracker.dateKey = todayKey;
    studiedTodayTracker.words.clear();
    studiedTodayTracker.directOnlyWords.clear();
  }
  return todayKey;
}

function rollbackTracker(ctx: OptimisticWordContext) {
  if (
    !ctx.todayDoneTrackerDateKey ||
    ensureTrackerDay(Date.now()) !== ctx.todayDoneTrackerDateKey
  ) {
    return;
  }
  if (ctx.todayDoneAddedWord) {
    studiedTodayTracker.words.delete(ctx.todayDoneAddedWord);
    if (ctx.todayDoneAddedDirectOnly) {
      studiedTodayTracker.directOnlyWords.delete(ctx.todayDoneAddedWord);
    }
  }
  if (ctx.todayDoneRemovedWord) {
    studiedTodayTracker.words.add(ctx.todayDoneRemovedWord);
    studiedTodayTracker.directOnlyWords.add(ctx.todayDoneRemovedWord);
  }
  if (ctx.todayDoneRemovedDirectOnly) {
    studiedTodayTracker.directOnlyWords.add(ctx.wordLower);
  }
}

function rollbackAppliedDelta(
  applyLocalProgressDelta: (delta: ProgressDelta) => void,
  ctx: OptimisticWordContext,
) {
  if (!hasAnyDelta(ctx.appliedDelta)) return;
  const sameStudyDay =
    Boolean(ctx.todayDoneTrackerDateKey) &&
    ctx.todayDoneTrackerDateKey === ensureTrackerDay(Date.now());
  const deltaToRevert: ProgressDelta = sameStudyDay
    ? negateDelta(ctx.appliedDelta)
    : {
        bookSlugs: ctx.appliedDelta.bookSlugs,
        doneDelta: -ctx.appliedDelta.doneDelta,
        reviewDelta: -ctx.appliedDelta.reviewDelta,
        dueDelta: -ctx.appliedDelta.dueDelta,
      };
  if (hasAnyDelta(deltaToRevert)) {
    applyLocalProgressDelta(deltaToRevert);
  }
}

export function syncBooksWithGuard(
  queryClient: ReturnType<typeof useQueryClient>,
  syncProgressFromServer: ReturnType<
    typeof useProgress
  >["syncProgressFromServer"],
  onError?: () => void,
): Promise<void> {
  if (inFlightProgressMutations > 0) return Promise.resolve();
  const syncSeq = ++progressSyncSeq;
  return queryClient
    .fetchQuery(
      trpcClient.loader.getBooksWithProgress.queryOptions(undefined, {
        staleTime: 0,
      }),
    )
    .then((data) => {
      if (syncSeq !== progressSyncSeq || inFlightProgressMutations > 0) return;
      syncProgressFromServer(data);
    })
    .catch(() => {
      if (syncSeq !== progressSyncSeq || inFlightProgressMutations > 0) return;
      onError?.();
    });
}

function hasAnyDelta(delta: ProgressDelta | null | undefined): delta is ProgressDelta {
  return Boolean(
    delta &&
      (delta.doneDelta ||
        delta.reviewDelta ||
        delta.dueDelta ||
        delta.todayDoneDelta),
  );
}

function isConflictError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const data = (err as { data?: { code?: unknown } }).data;
  return data?.code === "CONFLICT";
}

function beginProgressMutation() {
  inFlightProgressMutations += 1;
  ++progressSyncSeq;
  if (progressSyncTimer !== null) {
    window.clearTimeout(progressSyncTimer);
    progressSyncTimer = null;
  }
}

function scheduleProgressSync(
  queryClient: ReturnType<typeof useQueryClient>,
  syncProgressFromServer: ReturnType<
    typeof useProgress
  >["syncProgressFromServer"],
  showToast: (msg: string) => void,
  delayMs = 1500,
) {
  if (progressSyncTimer !== null) {
    window.clearTimeout(progressSyncTimer);
  }
  const syncSeq = ++progressSyncSeq;
  progressSyncTimer = window.setTimeout(() => {
    progressSyncTimer = null;
    void queryClient
      .cancelQueries(trpcClient.loader.getBooksWithProgress.pathFilter())
      .then(() =>
        queryClient.fetchQuery(
          trpcClient.loader.getBooksWithProgress.queryOptions(undefined, {
            staleTime: 0,
          }),
        ),
      )
      .then((data) => {
        if (syncSeq !== progressSyncSeq) return;
        syncProgressFromServer(data);
      })
      .catch(() => {
        if (syncSeq !== progressSyncSeq) return;
        showToast("进度同步失败，请稍后刷新");
      });
  }, delayMs);
}

function isMemoryDue(memory: IWordMemorySnapshot, nowMs: number): boolean {
  return (
    memory.status === "review" &&
    (memory.dueAt === null || memory.dueAt <= nowMs)
  );
}

function computeProgressDelta(
  bookSlugs: string[],
  fromMemory: IWordMemorySnapshot,
  toMemory: IWordMemorySnapshot,
  nowMs: number,
): ProgressDelta {
  const prevDone = fromMemory.status === "mastered" ? 1 : 0;
  const nextDone = toMemory.status === "mastered" ? 1 : 0;
  const prevReview = fromMemory.status === "review" ? 1 : 0;
  const nextReview = toMemory.status === "review" ? 1 : 0;
  const prevWasDue = isMemoryDue(fromMemory, nowMs) ? 1 : 0;
  const nextIsDue = isMemoryDue(toMemory, nowMs) ? 1 : 0;
  return {
    bookSlugs,
    doneDelta: nextDone - prevDone,
    reviewDelta: nextReview - prevReview,
    dueDelta: nextIsDue - prevWasDue,
  };
}

function negateDelta(delta: ProgressDelta): ProgressDelta {
  return {
    bookSlugs: delta.bookSlugs,
    doneDelta: -delta.doneDelta,
    reviewDelta: -delta.reviewDelta,
    dueDelta: -delta.dueDelta,
    ...(delta.todayDoneDelta ? { todayDoneDelta: -delta.todayDoneDelta } : {}),
  };
}

function reconcileServerDelta(
  applyLocalProgressDelta: (delta: ProgressDelta) => void,
  ctx: OptimisticWordContext | undefined,
  serverMemory: IWordMemorySnapshot,
  fallbackNowMs: number,
) {
  if (!ctx) return;
  if (!ctx.skippedOptimistic && ctx.predictedMemory && ctx.appliedDelta) {
    const corr = computeProgressDelta(
      ctx.bookSlugs,
      ctx.predictedMemory,
      serverMemory,
      ctx.deltaNowMs,
    );
    if (corr.doneDelta || corr.reviewDelta || corr.dueDelta) {
      applyLocalProgressDelta(corr);
      ctx.appliedDelta = {
        bookSlugs: ctx.bookSlugs,
        doneDelta: ctx.appliedDelta.doneDelta + corr.doneDelta,
        reviewDelta: ctx.appliedDelta.reviewDelta + corr.reviewDelta,
        dueDelta: ctx.appliedDelta.dueDelta + corr.dueDelta,
        ...(ctx.appliedDelta.todayDoneDelta
          ? { todayDoneDelta: ctx.appliedDelta.todayDoneDelta }
          : {}),
      };
    }
    return;
  }
  if (ctx.prevMemory) {
    const corr = computeProgressDelta(
      ctx.bookSlugs,
      ctx.prevMemory,
      serverMemory,
      fallbackNowMs,
    );
    if (corr.doneDelta || corr.reviewDelta || corr.dueDelta) {
      applyLocalProgressDelta(corr);
      const prevTodayDelta = ctx.appliedDelta?.todayDoneDelta ?? 0;
      ctx.appliedDelta = {
        ...corr,
        ...(prevTodayDelta ? { todayDoneDelta: prevTodayDelta } : {}),
      };
    }
  }
}

function nextWordSeq(wordLower: string): number {
  const seq = (wordOpSeq.get(wordLower) ?? 0) + 1;
  wordOpSeq.set(wordLower, seq);
  return seq;
}

// ASCII-only lowercasing to match SQLite COLLATE NOCASE semantics
function normalizeWord(word: string): string {
  return word.trim().replace(/[A-Z]/g, (c) => c.toLowerCase());
}

function shouldKeepInTab(
  tab: ListTabType,
  memory: IWordMemorySnapshot,
  nowMs: number,
): boolean {
  if (tab === ListTabType.ALL) return true;
  if (tab === ListTabType.UNDONE) return memory.status === "new";
  if (tab === ListTabType.DONE) return memory.status === "mastered";
  if (tab === ListTabType.DUE) {
    return (
      memory.status === "review" &&
      (memory.dueAt === null || memory.dueAt <= nowMs)
    );
  }
  return true;
}

function useShowToast() {
  const setToast = useSetAtom(toastMessageAtom);
  return (msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur));
    }, 2200);
  };
}

function queryHasWordInPages(
  query: Query,
  wordLower: string,
): boolean {
  const data = query.state.data as InfiniteData<IWordsPage | ISearchWordsPage> | undefined;
  if (!data?.pages) return false;
  for (const page of data.pages) {
    if (page.items.some((i) => normalizeWord(i.word) === wordLower)) {
      return true;
    }
  }
  return false;
}

function bundleQueryMatchesWord(
  query: Query,
  wordLower: string,
  targetSlugs: Set<string>,
): boolean {
  const data = query.state.data as IWordBundle | null | undefined;
  if (data && normalizeWord(data.word.word) === wordLower) {
    return true;
  }
  const input = (query.queryKey[1] as { input?: { wordSlug?: string } } | undefined)?.input;
  return Boolean(input?.wordSlug && targetSlugs.has(input.wordSlug));
}

function resolveWordInfo(
  queryClient: ReturnType<typeof useQueryClient>,
  params: { wordSlug?: string; word?: string },
): {
  wordLower: string;
  prevMemory: IWordMemorySnapshot;
  prevMemoryForDelta: IWordMemorySnapshot | null;
  hasAuthoritativeMemory: boolean;
  targetSlugs: Set<string>;
  bookSlugs: string[];
} {
  const wordsEntries = queryClient.getQueriesData<InfiniteData<IWordsPage>>(
    trpcClient.loader.getWordsPage.pathFilter(),
  );
  const searchEntries = queryClient.getQueriesData<
    InfiniteData<ISearchWordsPage>
  >(trpcClient.loader.searchWords.pathFilter());
  const bundleEntries = queryClient.getQueriesData<IWordBundle | null>(
    trpcClient.loader.getWordBundle.pathFilter(),
  );

  const targetSlugs = new Set<string>();
  const bookSlugSet = new Set<string>();
  if (params.wordSlug) targetSlugs.add(params.wordSlug);

  let wordLower = params.word ? normalizeWord(params.word) : "";
  if (!wordLower && params.wordSlug) {
    for (const [, data] of bundleEntries) {
      if (data && data.word.slug === params.wordSlug) {
        wordLower = normalizeWord(data.word.word);
        break;
      }
    }
    if (!wordLower) {
      for (const [, data] of wordsEntries) {
        if (!data) continue;
        for (const page of data.pages) {
          const hit = page.items.find((i) => i.slug === params.wordSlug);
          if (hit) {
            wordLower = normalizeWord(hit.word);
            break;
          }
        }
        if (wordLower) break;
      }
    }
    if (!wordLower) {
      for (const [, data] of searchEntries) {
        if (!data) continue;
        for (const page of data.pages) {
          const hit = page.items.find((i) => i.slug === params.wordSlug);
          if (hit) {
            wordLower = normalizeWord(hit.word);
            break;
          }
        }
        if (wordLower) break;
      }
    }
  }

  let prevMemory: IWordMemorySnapshot = EMPTY_WORD_MEMORY;
  let prevMemoryForDelta: IWordMemorySnapshot | null = null;
  let hasAuthoritativeMemory = false;

  if (wordLower) {
    for (const [, data] of bundleEntries) {
      if (data && normalizeWord(data.word.word) === wordLower) {
        targetSlugs.add(data.word.slug);
        if (data.word.bookSlug) bookSlugSet.add(data.word.bookSlug);
        if (!hasAuthoritativeMemory) {
          prevMemory = data.memory;
          prevMemoryForDelta = data.memory;
          hasAuthoritativeMemory = true;
        }
      }
    }
    let rowStatus: IWordRow["memoryStatus"] | null = null;
    for (const [, data] of [...wordsEntries, ...searchEntries]) {
      if (!data) continue;
      for (const page of data.pages) {
        for (const row of page.items) {
          if (normalizeWord(row.word) === wordLower) {
            targetSlugs.add(row.slug);
            if (row.bookSlug) bookSlugSet.add(row.bookSlug);
            if (rowStatus === null) {
              rowStatus = row.memoryStatus;
              if (!hasAuthoritativeMemory) {
                const rowMemory: IWordMemorySnapshot = {
                  ...EMPTY_WORD_MEMORY,
                  status: row.memoryStatus,
                  dueAt: row.dueAt,
                  reps: row.memoryStatus === "new" ? 0 : 1,
                  lapses: row.lapses ?? 0,
                };
                prevMemoryForDelta = rowMemory;
                if (row.memoryStatus !== "review") {
                  prevMemory = rowMemory;
                  hasAuthoritativeMemory = true;
                }
              }
            }
          }
        }
      }
    }
  }

  return {
    wordLower,
    prevMemory,
    prevMemoryForDelta,
    hasAuthoritativeMemory,
    targetSlugs,
    bookSlugs: [...bookSlugSet],
  };
}

function applyOptimisticWordState(
  queryClient: ReturnType<typeof useQueryClient>,
  wordLower: string,
  nextMemory: IWordMemorySnapshot,
  nowMs: number,
  recordSnapshot: boolean,
): Pick<OptimisticWordContext, "prevWordRows" | "prevSearchRows" | "prevBundles"> {
  const prevWordRows: SavedRowPosition[] = [];
  const prevSearchRows: SavedSearchRow[] = [];
  const prevBundles: SavedBundleState[] = [];
  const nextDone = nextMemory.status === "mastered";

  const wordsEntries = queryClient.getQueriesData<InfiniteData<IWordsPage>>(
    trpcClient.loader.getWordsPage.pathFilter(),
  );
  for (const [key, data] of wordsEntries) {
    if (!data) continue;
    const input = (key[1] as { input?: { tab?: ListTabType } } | undefined)
      ?.input;
    const tab = input?.tab ?? ListTabType.ALL;
    const keepRow = shouldKeepInTab(tab, nextMemory, nowMs);

    let changed = false;
    const pages = data.pages.map((page, pageIndex) => {
      let pageChanged = false;
      const nextItems: IWordRow[] = [];
      page.items.forEach((row, index) => {
        if (normalizeWord(row.word) !== wordLower) {
          nextItems.push(row);
          return;
        }
        changed = true;
        pageChanged = true;
        if (recordSnapshot) {
          prevWordRows.push({ queryKey: key, pageIndex, index, row });
        }
        if (keepRow) {
          nextItems.push({
            ...row,
            isDone: nextDone,
            memoryStatus: nextMemory.status,
            dueAt: nextMemory.dueAt,
            lapses: nextMemory.lapses,
          });
        }
      });
      return pageChanged ? { ...page, items: nextItems } : page;
    });

    if (changed) {
      queryClient.setQueryData<InfiniteData<IWordsPage>>(key, {
        ...data,
        pages,
      });
    }
  }

  const searchEntries = queryClient.getQueriesData<
    InfiniteData<ISearchWordsPage>
  >(trpcClient.loader.searchWords.pathFilter());
  for (const [key, data] of searchEntries) {
    if (!data) continue;
    let changed = false;
    const pages = data.pages.map((page) => ({
      ...page,
      items: page.items.map((row) => {
        if (normalizeWord(row.word) !== wordLower) return row;
        changed = true;
        if (recordSnapshot) {
          prevSearchRows.push({ queryKey: key, row });
        }
        return {
          ...row,
          isDone: nextDone,
          memoryStatus: nextMemory.status,
          dueAt: nextMemory.dueAt,
          lapses: nextMemory.lapses,
        };
      }),
    }));
    if (changed) {
      queryClient.setQueryData<InfiniteData<ISearchWordsPage>>(key, {
        ...data,
        pages,
      });
    }
  }

  const bundleEntries = queryClient.getQueriesData<IWordBundle | null>(
    trpcClient.loader.getWordBundle.pathFilter(),
  );
  for (const [key, data] of bundleEntries) {
    if (!data || normalizeWord(data.word.word) !== wordLower) continue;
    if (recordSnapshot) {
      prevBundles.push({
        queryKey: key,
        isDone: data.isDone,
        memory: data.memory,
      });
    }
    queryClient.setQueryData<IWordBundle | null>(key, {
      ...data,
      isDone: nextDone,
      memory: nextMemory,
    });
  }

  return { prevWordRows, prevSearchRows, prevBundles };
}

function rollbackOptimisticWordState(
  queryClient: ReturnType<typeof useQueryClient>,
  ctx: OptimisticWordContext | undefined,
) {
  if (!ctx || ctx.skippedOptimistic) return;

  const groupedWordRows = new Map<QueryKey, SavedRowPosition[]>();
  for (const entry of ctx.prevWordRows) {
    const list = groupedWordRows.get(entry.queryKey) ?? [];
    list.push(entry);
    groupedWordRows.set(entry.queryKey, list);
  }

  for (const [key, entries] of groupedWordRows) {
    queryClient.setQueryData<InfiniteData<IWordsPage>>(key, (data) => {
      if (!data) return data;
      const pages = data.pages.map((p) => ({ ...p, items: [...p.items] }));
      const ordered = [...entries].sort(
        (a, b) => a.pageIndex - b.pageIndex || a.index - b.index,
      );
      for (const item of ordered) {
        const page = pages[item.pageIndex];
        if (!page) continue;
        const existingIdx = page.items.findIndex(
          (r) => r.slug === item.row.slug,
        );
        if (existingIdx >= 0) {
          page.items[existingIdx] = item.row;
        } else {
          const insertAt = Math.min(item.index, page.items.length);
          page.items.splice(insertAt, 0, item.row);
        }
      }
      return { ...data, pages };
    });
  }

  const groupedSearchRows = new Map<QueryKey, Map<string, IWordRow>>();
  for (const entry of ctx.prevSearchRows) {
    const map = groupedSearchRows.get(entry.queryKey) ?? new Map();
    map.set(entry.row.slug, entry.row);
    groupedSearchRows.set(entry.queryKey, map);
  }

  for (const [key, rowMap] of groupedSearchRows) {
    queryClient.setQueryData<InfiniteData<ISearchWordsPage>>(key, (data) => {
      if (!data) return data;
      return {
        ...data,
        pages: data.pages.map((page) => ({
          ...page,
          items: page.items.map((row) => rowMap.get(row.slug) ?? row),
        })),
      };
    });
  }

  for (const bundleSnap of ctx.prevBundles) {
    queryClient.setQueryData<IWordBundle | null>(
      bundleSnap.queryKey,
      (data) => {
        if (!data || normalizeWord(data.word.word) !== ctx.wordLower) {
          return data;
        }
        return {
          ...data,
          isDone: bundleSnap.isDone,
          memory: bundleSnap.memory,
        };
      },
    );
  }
}

async function cancelTargetedWordQueries(
  queryClient: ReturnType<typeof useQueryClient>,
  wordLower: string,
  targetSlugs: Set<string>,
) {
  await Promise.all([
    queryClient.cancelQueries({
      ...trpcClient.loader.getWordsPage.pathFilter(),
      predicate: (query) => queryHasWordInPages(query, wordLower),
    }),
    queryClient.cancelQueries({
      ...trpcClient.loader.searchWords.pathFilter(),
      predicate: (query) => queryHasWordInPages(query, wordLower),
    }),
    queryClient.cancelQueries({
      ...trpcClient.loader.getWordBundle.pathFilter(),
      predicate: (query) =>
        bundleQueryMatchesWord(query, wordLower, targetSlugs),
    }),
  ]);
}

function settleProgressAndLists(
  queryClient: ReturnType<typeof useQueryClient>,
  syncProgressFromServer: ReturnType<
    typeof useProgress
  >["syncProgressFromServer"],
  showToast: (msg: string) => void,
  ctx: OptimisticWordContext | undefined,
  err: unknown,
) {
  if (ctx) {
    inFlightProgressMutations = Math.max(0, inFlightProgressMutations - 1);
  }
  const isError = Boolean(err);
  const isConflict = isConflictError(err);

  if (ctx && ctx.seq !== wordOpSeq.get(ctx.wordLower)) {
    if (inFlightProgressMutations === 0) {
      scheduleProgressSync(
        queryClient,
        syncProgressFromServer,
        showToast,
        isConflict ? 0 : 1500,
      );
    }
    return;
  }

  if (inFlightProgressMutations === 0) {
    scheduleProgressSync(
      queryClient,
      syncProgressFromServer,
      showToast,
      isConflict ? 0 : 1500,
    );
  }

  void queryClient.invalidateQueries({
    ...trpcClient.loader.getStudyStats.pathFilter(),
    refetchType: "active",
  });
  const conflictWordQueryHashes =
    isConflict && ctx
      ? new Set(ctx.prevWordRows.map((entry) => hashKey(entry.queryKey)))
      : null;

  void queryClient.invalidateQueries({
    ...trpcClient.loader.getWordsPage.pathFilter(),
    refetchType:
      isError || ctx?.skippedOptimistic ? "active" : "none",
    predicate: (query) => {
      if (isConflict && ctx?.wordLower) {
        return (
          conflictWordQueryHashes?.has(query.queryHash) ||
          queryHasWordInPages(query, ctx.wordLower)
        );
      }
      const input = (
        query.queryKey[1] as { input?: { tab?: ListTabType } } | undefined
      )?.input;
      const tab = input?.tab ?? ListTabType.ALL;
      return tab !== ListTabType.ALL;
    },
  });

  if (ctx?.wordLower) {
    if (isConflict) {
      void queryClient.invalidateQueries({
        ...trpcClient.loader.getWordBundle.pathFilter(),
        refetchType: "active",
        predicate: (query) =>
          bundleQueryMatchesWord(query, ctx.wordLower, ctx.targetSlugs),
      });
    } else if (isError) {
      void queryClient.invalidateQueries({
        ...trpcClient.loader.getWordBundle.pathFilter(),
        refetchType: "none",
        predicate: (query) =>
          bundleQueryMatchesWord(query, ctx.wordLower, ctx.targetSlugs),
      });
    } else {
      void queryClient.invalidateQueries({
        ...trpcClient.loader.getWordBundle.pathFilter(),
        refetchType: "active",
        predicate: (query) =>
          query.state.data === undefined &&
          bundleQueryMatchesWord(query, ctx.wordLower, ctx.targetSlugs),
      });
    }
    void queryClient.invalidateQueries({
      ...trpcClient.loader.searchWords.pathFilter(),
      refetchType: isConflict ? "active" : "none",
      predicate: (query) => queryHasWordInPages(query, ctx.wordLower),
    });
  }
}

export function useWordDoneMutation() {
  const queryClient = useQueryClient();
  const { syncProgressFromServer, applyLocalProgressDelta } = useProgress();
  const showToast = useShowToast();

  return useMutation(
    trpcClient.action.setWordDone.mutationOptions({
      onMutate: async (vars: {
        wordSlug: string;
        done: boolean;
        durationSec?: number;
      }) => {
        const { wordLower, prevMemoryForDelta, targetSlugs, bookSlugs } =
          resolveWordInfo(queryClient, {
            wordSlug: vars.wordSlug,
          });
        if (!wordLower) return undefined;

        beginProgressMutation();
        const seq = nextWordSeq(wordLower);
        await cancelTargetedWordQueries(queryClient, wordLower, targetSlugs);

        const nowMs = Date.now();
        const todayKey = ensureTrackerDay(nowMs);
        const alreadyToday =
          studiedTodayTracker.words.has(wordLower) ||
          (prevMemoryForDelta?.lastReviewAt != null &&
            shanghaiStudyDateKey(prevMemoryForDelta.lastReviewAt) === todayKey);
        let todayDoneDelta = 0;
        let todayDoneAddedWord: string | null = null;
        let todayDoneAddedDirectOnly = false;
        let todayDoneRemovedWord: string | null = null;
        if (vars.done) {
          if (!alreadyToday) {
            studiedTodayTracker.words.add(wordLower);
            studiedTodayTracker.directOnlyWords.add(wordLower);
            todayDoneDelta = 1;
            todayDoneAddedWord = wordLower;
            todayDoneAddedDirectOnly = true;
          }
        } else if (studiedTodayTracker.directOnlyWords.has(wordLower)) {
          studiedTodayTracker.words.delete(wordLower);
          studiedTodayTracker.directOnlyWords.delete(wordLower);
          todayDoneDelta = -1;
          todayDoneRemovedWord = wordLower;
        }

        const nextMemory: IWordMemorySnapshot = vars.done
          ? {
              status: "mastered",
              dueAt: nextStudyDayStartMs(nowMs, 30),
              stability: 30,
              difficulty: 5,
              reps: 1,
              lapses: 0,
              fsrsState: 2,
              lastReviewAt: nowMs,
            }
          : EMPTY_WORD_MEMORY;

        const snap = applyOptimisticWordState(
          queryClient,
          wordLower,
          nextMemory,
          nowMs,
          true,
        );
        saveLatestWordCacheMeta(wordLower, snap.prevWordRows, bookSlugs, nextMemory);
        const baseDelta = prevMemoryForDelta
          ? computeProgressDelta(bookSlugs, prevMemoryForDelta, nextMemory, nowMs)
          : null;
        const appliedDelta: ProgressDelta | null =
          baseDelta || todayDoneDelta
            ? {
                bookSlugs,
                doneDelta: baseDelta?.doneDelta ?? 0,
                reviewDelta: baseDelta?.reviewDelta ?? 0,
                dueDelta: baseDelta?.dueDelta ?? 0,
                ...(todayDoneDelta ? { todayDoneDelta } : {}),
              }
            : null;
        if (hasAnyDelta(appliedDelta)) {
          applyLocalProgressDelta(appliedDelta);
        }
        return {
          wordLower,
          seq,
          skippedOptimistic: false,
          targetSlugs,
          bookSlugs,
          appliedDelta,
          predictedMemory: nextMemory,
          prevMemory: prevMemoryForDelta,
          deltaNowMs: nowMs,
          todayDoneTrackerDateKey: todayKey,
          todayDoneAddedWord,
          todayDoneAddedDirectOnly,
          todayDoneRemovedWord,
          ...snap,
        };
      },
      onSuccess: (res, _vars, ctx) => {
        if (ctx && ctx.seq !== wordOpSeq.get(ctx.wordLower)) return;
        const nowMs = Date.now();
        const resSnap = applyOptimisticWordState(
          queryClient,
          res.wordLower,
          res.memory,
          nowMs,
          Boolean(ctx?.skippedOptimistic),
        );
        reconcileServerDelta(applyLocalProgressDelta, ctx, res.memory, nowMs);
        if (ctx) {
          saveLatestWordCacheMeta(
            normalizeWord(res.wordLower),
            resSnap.prevWordRows,
            ctx.bookSlugs,
            res.memory,
          );
        }
      },
      onError: (err, _vars, ctx) => {
        if (!ctx || ctx.seq !== wordOpSeq.get(ctx.wordLower)) return;
        if (isConflictError(err)) {
          showToast("状态已在其他页面更新，正在刷新");
          return;
        }
        rollbackTracker(ctx);
        rollbackOptimisticWordState(queryClient, ctx);
        rollbackAppliedDelta(applyLocalProgressDelta, ctx);
        showToast("保存进度失败，已回滚");
      },
      onSettled: (_data, err, _vars, ctx) => {
        settleProgressAndLists(
          queryClient,
          syncProgressFromServer,
          showToast,
          ctx,
          err,
        );
      },
    }),
  );
}

export function useWordReviewMutation() {
  const queryClient = useQueryClient();
  const { syncProgressFromServer, applyLocalProgressDelta } = useProgress();
  const showToast = useShowToast();

  return useMutation(
    trpcClient.action.reviewWord.mutationOptions({
      onMutate: async (vars: {
        word: string;
        wordSlug?: string;
        grade: FsrsGrade;
        durationSec?: number;
      }) => {
        const {
          wordLower,
          prevMemory,
          prevMemoryForDelta,
          hasAuthoritativeMemory,
          targetSlugs,
          bookSlugs,
        } = resolveWordInfo(queryClient, {
          word: vars.word,
          wordSlug: vars.wordSlug,
        });
        if (!wordLower) return undefined;

        beginProgressMutation();
        const seq = nextWordSeq(wordLower);
        await cancelTargetedWordQueries(queryClient, wordLower, targetSlugs);

        const nowMs = Date.now();
        const todayKey = ensureTrackerDay(nowMs);
        const alreadyToday =
          studiedTodayTracker.words.has(wordLower) ||
          (prevMemoryForDelta?.lastReviewAt != null &&
            shanghaiStudyDateKey(prevMemoryForDelta.lastReviewAt) === todayKey);
        const todayDoneRemovedDirectOnly =
          studiedTodayTracker.directOnlyWords.delete(wordLower);
        let todayDoneDelta = 0;
        let todayDoneAddedWord: string | null = null;
        if (!alreadyToday) {
          studiedTodayTracker.words.add(wordLower);
          todayDoneDelta = 1;
          todayDoneAddedWord = wordLower;
        }

        if (!hasAuthoritativeMemory) {
          const existingRows = collectWordRowPositions(queryClient, wordLower);
          if (existingRows.length > 0 || prevMemoryForDelta) {
            saveLatestWordCacheMeta(
              wordLower,
              existingRows,
              bookSlugs,
              prevMemoryForDelta ?? EMPTY_WORD_MEMORY,
            );
          }
          const appliedDelta: ProgressDelta | null = todayDoneDelta
            ? {
                bookSlugs,
                doneDelta: 0,
                reviewDelta: 0,
                dueDelta: 0,
                todayDoneDelta,
              }
            : null;
          if (appliedDelta) {
            applyLocalProgressDelta(appliedDelta);
          }
          return {
            wordLower,
            seq,
            skippedOptimistic: true,
            targetSlugs,
            bookSlugs,
            appliedDelta,
            predictedMemory: null,
            prevMemory: prevMemoryForDelta,
            deltaNowMs: nowMs,
            todayDoneTrackerDateKey: todayKey,
            todayDoneAddedWord,
            todayDoneAddedDirectOnly: false,
            todayDoneRemovedWord: null,
            todayDoneRemovedDirectOnly,
            prevWordRows: [],
            prevSearchRows: [],
            prevBundles: [],
          };
        }

        const scheduled = scheduleFsrsReview(prevMemory, vars.grade, nowMs);
        const snap = applyOptimisticWordState(
          queryClient,
          wordLower,
          scheduled.memory,
          nowMs,
          true,
        );
        saveLatestWordCacheMeta(
          wordLower,
          snap.prevWordRows,
          bookSlugs,
          scheduled.memory,
        );
        const baseDelta = computeProgressDelta(
          bookSlugs,
          prevMemory,
          scheduled.memory,
          nowMs,
        );
        const appliedDelta: ProgressDelta = todayDoneDelta
          ? { ...baseDelta, todayDoneDelta }
          : baseDelta;
        if (hasAnyDelta(appliedDelta)) {
          applyLocalProgressDelta(appliedDelta);
        }
        return {
          wordLower,
          seq,
          skippedOptimistic: false,
          targetSlugs,
          bookSlugs,
          appliedDelta,
          predictedMemory: scheduled.memory,
          prevMemory,
          deltaNowMs: nowMs,
          todayDoneTrackerDateKey: todayKey,
          todayDoneAddedWord,
          todayDoneAddedDirectOnly: false,
          todayDoneRemovedWord: null,
          todayDoneRemovedDirectOnly,
          ...snap,
        };
      },
      onSuccess: (res, _vars, ctx) => {
        if (ctx && ctx.seq !== wordOpSeq.get(ctx.wordLower)) return;
        const nowMs = Date.now();
        const resSnap = applyOptimisticWordState(
          queryClient,
          res.wordLower,
          res.memory,
          nowMs,
          Boolean(ctx?.skippedOptimistic),
        );
        reconcileServerDelta(applyLocalProgressDelta, ctx, res.memory, nowMs);
        saveLatestWordCacheMeta(
          normalizeWord(res.wordLower),
          resSnap.prevWordRows,
          ctx?.bookSlugs ?? [],
          res.memory,
        );
      },
      onError: (err, _vars, ctx) => {
        if (!ctx || ctx.seq !== wordOpSeq.get(ctx.wordLower)) return;
        if (isConflictError(err)) {
          showToast("状态已在其他页面更新，正在刷新");
          return;
        }
        rollbackTracker(ctx);
        rollbackOptimisticWordState(queryClient, ctx);
        rollbackAppliedDelta(applyLocalProgressDelta, ctx);
        showToast("保存复习评分失败，已回滚");
      },
      onSettled: (_data, err, _vars, ctx) => {
        settleProgressAndLists(
          queryClient,
          syncProgressFromServer,
          showToast,
          ctx,
          err,
        );
      },
    }),
  );
}

export function useWordUndoMutation() {
  const queryClient = useQueryClient();
  const { syncProgressFromServer, applyLocalProgressDelta } = useProgress();
  const showToast = useShowToast();

  return useMutation(
    trpcClient.action.undoWord.mutationOptions({
      onMutate: async (undo: IWordUndoPayload): Promise<UndoOptimisticContext | undefined> => {
        const wordLower = normalizeWord(undo.wordLower);
        if (!wordLower) return undefined;

        const restoredMemory: IWordMemorySnapshot = undo.prevMemoryRow
          ? {
              status: undo.prevMemoryRow.status,
              dueAt: undo.prevMemoryRow.dueAt,
              stability: undo.prevMemoryRow.stability,
              difficulty: undo.prevMemoryRow.difficulty,
              reps: undo.prevMemoryRow.reps,
              lapses: undo.prevMemoryRow.lapses,
              fsrsState: undo.prevMemoryRow.fsrsState,
              lastReviewAt: undo.prevMemoryRow.lastReviewAt,
            }
          : EMPTY_WORD_MEMORY;

        const info = resolveWordInfo(queryClient, { word: wordLower });
        const savedMeta = latestWordCacheMeta.get(wordLower);
        const bookSlugs = [
          ...new Set([...info.bookSlugs, ...(savedMeta?.bookSlugs ?? [])]),
        ];
        const fromMemory: IWordMemorySnapshot = info.hasAuthoritativeMemory
          ? info.prevMemory
          : (savedMeta?.currentMemory ??
            info.prevMemoryForDelta ??
            (undo.expectedAfter.exists
              ? {
                  ...EMPTY_WORD_MEMORY,
                  status: undo.expectedAfter.status,
                  dueAt: undo.expectedAfter.status === "review" ? 0 : null,
                  reps: undo.expectedAfter.reps,
                }
              : EMPTY_WORD_MEMORY));

        beginProgressMutation();
        const seq = nextWordSeq(wordLower);
        await cancelTargetedWordQueries(queryClient, wordLower, info.targetSlugs);

        const nowMs = Date.now();
        const todayKey = ensureTrackerDay(nowMs);
        const wasInWords = studiedTodayTracker.words.has(wordLower);
        const wasInDirectOnly = studiedTodayTracker.directOnlyWords.has(wordLower);
        if (undo.studyDate === todayKey) {
          if (undo.prevStudyLogRow === null) {
            studiedTodayTracker.words.delete(wordLower);
            studiedTodayTracker.directOnlyWords.delete(wordLower);
          } else {
            studiedTodayTracker.words.add(wordLower);
            if (undo.prevStudyLogRow.reviewCount === 0) {
              studiedTodayTracker.directOnlyWords.add(wordLower);
            } else {
              studiedTodayTracker.directOnlyWords.delete(wordLower);
            }
          }
        }
        const todayDoneDelta =
          undo.studyDate === todayKey
            ? (undo.prevStudyLogRow !== null ? 1 : 0) -
              (undo.afterHasStudyLog ? 1 : 0)
            : 0;

        const snap = applyOptimisticWordState(
          queryClient,
          wordLower,
          restoredMemory,
          nowMs,
          true,
        );

        const insertedForRollback: Array<{ queryKey: QueryKey; slug: string }> =
          [];
        const wordsEntries = queryClient.getQueriesData<InfiniteData<IWordsPage>>(
          trpcClient.loader.getWordsPage.pathFilter(),
        );
        for (const [key, data] of wordsEntries) {
          if (!data || data.pages.length === 0) continue;
          const alreadyPresent = data.pages.some((page) =>
            page.items.some((item) => normalizeWord(item.word) === wordLower),
          );
          if (alreadyPresent) continue;

          const input = (
            key[1] as
              | {
                  input?: {
                    bookSlug?: string;
                    tab?: ListTabType;
                    dueScope?: string;
                    dueBeforeMs?: number;
                  };
                }
              | undefined
          )?.input;
          const tab = input?.tab ?? ListTabType.ALL;
          const cutoff = input?.dueBeforeMs ?? nowMs;
          const isGlobalDue =
            tab === ListTabType.DUE && input?.dueScope === "all";
          if (!shouldKeepInTab(tab, restoredMemory, cutoff)) continue;

          const savedRows = savedMeta?.rows ?? [];
          const exactKeyHash = hashKey(key);
          const matched =
            savedRows.find((r) => hashKey(r.queryKey) === exactKeyHash) ??
            savedRows.find((r) =>
              isGlobalDue
                ? true
                : !input?.bookSlug || r.row.bookSlug === input.bookSlug,
            );
          if (!matched) continue;

          const restoredRow: IWordRow = {
            ...matched.row,
            isDone: restoredMemory.status === "mastered",
            memoryStatus: restoredMemory.status,
            dueAt: restoredMemory.dueAt,
          };
          if (
            data.pages.some((page) =>
              page.items.some((item) => item.slug === restoredRow.slug),
            )
          ) {
            continue;
          }

          const targetPageIdxFound = data.pages.findIndex((page) =>
            page.items.some((item) => item.id > restoredRow.id),
          );
          const targetPageIdx =
            targetPageIdxFound >= 0
              ? targetPageIdxFound
              : Math.min(matched.pageIndex, Math.max(0, data.pages.length - 1));
          const nextPages = data.pages.map((page, pageIndex) => {
            if (pageIndex !== targetPageIdx) return page;
            const nextItems = [...page.items];
            const insertAt = nextItems.findIndex(
              (item) => item.id > restoredRow.id,
            );
            if (insertAt >= 0) {
              nextItems.splice(insertAt, 0, restoredRow);
            } else {
              nextItems.push(restoredRow);
            }
            return { ...page, items: nextItems };
          });

          queryClient.setQueryData<InfiniteData<IWordsPage>>(key, {
            ...data,
            pages: nextPages,
          });
          insertedForRollback.push({ queryKey: key, slug: restoredRow.slug });
        }

        const baseDelta = computeProgressDelta(
          bookSlugs,
          fromMemory,
          restoredMemory,
          nowMs,
        );
        const appliedDelta: ProgressDelta = todayDoneDelta
          ? { ...baseDelta, todayDoneDelta }
          : baseDelta;
        if (hasAnyDelta(appliedDelta)) {
          applyLocalProgressDelta(appliedDelta);
        }

        saveLatestWordCacheMeta(
          wordLower,
          snap.prevWordRows,
          bookSlugs,
          restoredMemory,
        );

        return {
          wordLower,
          seq,
          skippedOptimistic: false,
          targetSlugs: info.targetSlugs,
          bookSlugs,
          appliedDelta,
          predictedMemory: restoredMemory,
          prevMemory: fromMemory,
          deltaNowMs: nowMs,
          todayDoneTrackerDateKey: todayKey,
          todayDoneAddedWord: null,
          todayDoneAddedDirectOnly: false,
          todayDoneRemovedWord: null,
          todayDoneRemovedDirectOnly: false,
          prevTrackerWasInWords: wasInWords,
          prevTrackerWasInDirectOnly: wasInDirectOnly,
          insertedForRollback,
          ...snap,
        };
      },
      onSuccess: (res, _vars, ctx) => {
        if (ctx && ctx.seq !== wordOpSeq.get(ctx.wordLower)) return;
        const nowMs = Date.now();
        applyOptimisticWordState(
          queryClient,
          res.wordLower,
          res.memory,
          nowMs,
          false,
        );
        reconcileServerDelta(applyLocalProgressDelta, ctx, res.memory, nowMs);
        saveLatestWordCacheMeta(
          normalizeWord(res.wordLower),
          [],
          ctx?.bookSlugs ?? [],
          res.memory,
        );
      },
      onError: (err, _vars, ctx) => {
        if (!ctx || ctx.seq !== wordOpSeq.get(ctx.wordLower)) return;
        if (isConflictError(err)) {
          showToast("状态已在其他页面更新，正在刷新");
          return;
        }
        if (
          ctx.todayDoneTrackerDateKey &&
          ensureTrackerDay(Date.now()) === ctx.todayDoneTrackerDateKey
        ) {
          if (ctx.prevTrackerWasInWords) {
            studiedTodayTracker.words.add(ctx.wordLower);
          } else {
            studiedTodayTracker.words.delete(ctx.wordLower);
          }
          if (ctx.prevTrackerWasInDirectOnly) {
            studiedTodayTracker.directOnlyWords.add(ctx.wordLower);
          } else {
            studiedTodayTracker.directOnlyWords.delete(ctx.wordLower);
          }
        }
        for (const entry of ctx.insertedForRollback) {
          queryClient.setQueryData<InfiniteData<IWordsPage>>(
            entry.queryKey,
            (data) => {
              if (!data) return data;
              let changed = false;
              const pages = data.pages.map((page) => {
                const nextItems = page.items.filter(
                  (item) => item.slug !== entry.slug,
                );
                if (nextItems.length !== page.items.length) {
                  changed = true;
                  return { ...page, items: nextItems };
                }
                return page;
              });
              return changed ? { ...data, pages } : data;
            },
          );
        }
        rollbackOptimisticWordState(queryClient, ctx);
        rollbackAppliedDelta(applyLocalProgressDelta, ctx);
        const currentMeta = latestWordCacheMeta.get(ctx.wordLower);
        if (currentMeta && ctx.prevMemory) {
          latestWordCacheMeta.set(ctx.wordLower, {
            ...currentMeta,
            currentMemory: ctx.prevMemory,
          });
        }
        showToast("撤销失败，已回滚");
      },
      onSettled: (_data, err, _vars, ctx) => {
        settleProgressAndLists(
          queryClient,
          syncProgressFromServer,
          showToast,
          ctx,
          err,
        );
      },
    }),
  );
}
