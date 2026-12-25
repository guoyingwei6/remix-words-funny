import {
  useMutation,
  useQueryClient,
  type InfiniteData,
  type Query,
  type QueryKey,
} from "@tanstack/react-query";
import { useSetAtom } from "jotai";
import { EMPTY_WORD_MEMORY, scheduleFsrsReview } from "~/common/fsrs";
import { useProgress } from "~/common/progressContext";
import { toastMessageAtom } from "~/common/store";
import { trpcClient } from "~/common/trpc";
import {
  ListTabType,
  type FsrsGrade,
  type ISearchWordsPage,
  type IWordBundle,
  type IWordMemorySnapshot,
  type IWordRow,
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
  prevWordRows: SavedRowPosition[];
  prevSearchRows: SavedSearchRow[];
  prevBundles: SavedBundleState[];
};

const wordOpSeq = new Map<string, number>();
let progressSyncSeq = 0;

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
  hasAuthoritativeMemory: boolean;
  targetSlugs: Set<string>;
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
  let hasAuthoritativeMemory = false;

  if (wordLower) {
    for (const [, data] of bundleEntries) {
      if (data && normalizeWord(data.word.word) === wordLower) {
        targetSlugs.add(data.word.slug);
        if (!hasAuthoritativeMemory) {
          prevMemory = data.memory;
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
            if (rowStatus === null) {
              rowStatus = row.memoryStatus;
              if (!hasAuthoritativeMemory && row.memoryStatus !== "review") {
                prevMemory = {
                  ...EMPTY_WORD_MEMORY,
                  status: row.memoryStatus,
                  dueAt: row.dueAt,
                  reps: row.memoryStatus === "new" ? 0 : 1,
                };
                hasAuthoritativeMemory = true;
              }
            }
          }
        }
      }
    }
  }

  return { wordLower, prevMemory, hasAuthoritativeMemory, targetSlugs };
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
) {
  if (ctx && ctx.seq !== wordOpSeq.get(ctx.wordLower)) {
    return;
  }

  const syncSeq = ++progressSyncSeq;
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

  void queryClient.invalidateQueries(
    trpcClient.loader.getStudyStats.pathFilter(),
  );
  void queryClient.invalidateQueries({
    ...trpcClient.loader.getWordsPage.pathFilter(),
    predicate: (query) => {
      const input = (
        query.queryKey[1] as { input?: { tab?: ListTabType } } | undefined
      )?.input;
      const tab = input?.tab ?? ListTabType.ALL;
      return tab !== ListTabType.ALL;
    },
  });

  if (ctx?.wordLower) {
    void queryClient.invalidateQueries({
      ...trpcClient.loader.getWordBundle.pathFilter(),
      predicate: (query) =>
        bundleQueryMatchesWord(query, ctx.wordLower, ctx.targetSlugs),
    });
    void queryClient.invalidateQueries({
      ...trpcClient.loader.searchWords.pathFilter(),
      predicate: (query) => queryHasWordInPages(query, ctx.wordLower),
    });
  }
}

export function useWordDoneMutation() {
  const queryClient = useQueryClient();
  const { syncProgressFromServer } = useProgress();
  const showToast = useShowToast();

  return useMutation(
    trpcClient.action.setWordDone.mutationOptions({
      onMutate: async (vars: { wordSlug: string; done: boolean }) => {
        const { wordLower, targetSlugs } = resolveWordInfo(queryClient, {
          wordSlug: vars.wordSlug,
        });
        if (!wordLower) return undefined;

        const seq = nextWordSeq(wordLower);
        await cancelTargetedWordQueries(queryClient, wordLower, targetSlugs);

        const nowMs = Date.now();
        const nextMemory: IWordMemorySnapshot = vars.done
          ? {
              status: "mastered",
              dueAt: nowMs + 30 * 86_400_000,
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
        return {
          wordLower,
          seq,
          skippedOptimistic: false,
          targetSlugs,
          ...snap,
        };
      },
      onSuccess: (res, _vars, ctx) => {
        if (ctx && ctx.seq !== wordOpSeq.get(ctx.wordLower)) return;
        applyOptimisticWordState(
          queryClient,
          res.wordLower,
          res.memory,
          Date.now(),
          false,
        );
      },
      onError: (_err, _vars, ctx) => {
        if (!ctx || ctx.seq !== wordOpSeq.get(ctx.wordLower)) return;
        rollbackOptimisticWordState(queryClient, ctx);
        showToast("保存进度失败，已回滚");
      },
      onSettled: (_data, _err, _vars, ctx) => {
        settleProgressAndLists(
          queryClient,
          syncProgressFromServer,
          showToast,
          ctx,
        );
      },
    }),
  );
}

export function useWordReviewMutation() {
  const queryClient = useQueryClient();
  const { syncProgressFromServer } = useProgress();
  const showToast = useShowToast();

  return useMutation(
    trpcClient.action.reviewWord.mutationOptions({
      onMutate: async (vars: {
        word: string;
        wordSlug?: string;
        grade: FsrsGrade;
      }) => {
        const { wordLower, prevMemory, hasAuthoritativeMemory, targetSlugs } =
          resolveWordInfo(queryClient, {
            word: vars.word,
            wordSlug: vars.wordSlug,
          });
        if (!wordLower) return undefined;

        const seq = nextWordSeq(wordLower);
        await cancelTargetedWordQueries(queryClient, wordLower, targetSlugs);

        if (!hasAuthoritativeMemory) {
          return {
            wordLower,
            seq,
            skippedOptimistic: true,
            targetSlugs,
            prevWordRows: [],
            prevSearchRows: [],
            prevBundles: [],
          };
        }

        const nowMs = Date.now();
        const scheduled = scheduleFsrsReview(prevMemory, vars.grade, nowMs);
        const snap = applyOptimisticWordState(
          queryClient,
          wordLower,
          scheduled.memory,
          nowMs,
          true,
        );
        return {
          wordLower,
          seq,
          skippedOptimistic: false,
          targetSlugs,
          ...snap,
        };
      },
      onSuccess: (res, _vars, ctx) => {
        if (ctx && ctx.seq !== wordOpSeq.get(ctx.wordLower)) return;
        applyOptimisticWordState(
          queryClient,
          res.wordLower,
          res.memory,
          Date.now(),
          false,
        );
        showToast(
          res.graduated
            ? "已毕业并归入已掌握"
            : `已排期：${res.intervalLabel} 后复习`,
        );
      },
      onError: (_err, _vars, ctx) => {
        if (!ctx || ctx.seq !== wordOpSeq.get(ctx.wordLower)) return;
        rollbackOptimisticWordState(queryClient, ctx);
        showToast("保存复习评分失败，已回滚");
      },
      onSettled: (_data, _err, _vars, ctx) => {
        settleProgressAndLists(
          queryClient,
          syncProgressFromServer,
          showToast,
          ctx,
        );
      },
    }),
  );
}
