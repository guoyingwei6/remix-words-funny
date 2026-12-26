import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import {
  BarChart2,
  BookOpen,
  Eye,
  EyeOff,
  Search,
  Undo2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { data as rrData } from "react-router";
import { getBooksCatalog, getWordBundle, getWordsPage } from "~/.server/queries";
import {
  playWordAudio,
  preloadAudioUrl,
  preloadImageUrl,
  stopSentenceAudio,
} from "~/common/audio";
import { LAST_BOOK_COOKIE } from "~/common/constants";
import { nextStudyDayStartMs, shanghaiStudyDateKey } from "~/common/fsrs";
import { useProgress } from "~/common/progressContext";
import {
  dueScopeAtom,
  hideMeaningAtom,
  isBooksDrawerOpenAtom,
  isManageBooksModalOpenAtom,
  isSearchOpenAtom,
  isStatsModalOpenAtom,
  isWordDrawerOpenAtom,
  lightboxImageAtom,
  listTabAtom,
  searchScopeAtom,
  searchWordAtom,
  toastMessageAtom,
  viewModeAtom,
  wordDetailSlugAtom,
} from "~/common/store";
import { trpcClient } from "~/common/trpc";
import {
  ListTabType,
  type DueScope,
  type FsrsGrade,
  type IWordRow,
  type IWordUndoPayload,
} from "~/common/types";
import { BooksDrawer } from "~/components/BooksDrawer";
import { FlashcardView } from "~/components/FlashcardView";
import { ManageBooksModal } from "~/components/ManageBooksModal";
import { StatsModal } from "~/components/StatsModal";
import { ToastBar } from "~/components/ToastBar";
import { WordDetailView } from "~/components/WordDetailView";
import { WordListRow } from "~/components/WordListRow";
import { useAppTheme } from "~/hooks/useAppTheme";
import { useAutoPlay } from "~/hooks/useAutoPlay";
import { useDebounceSearchWord } from "~/hooks/useDebounceSearchWord";
import { useDesktopTwoPane } from "~/hooks/useDesktopTwoPane";
import {
  syncBooksWithGuard,
  useWordDoneMutation,
  useWordReviewMutation,
  useWordUndoMutation,
} from "~/hooks/useWordDoneMutation";
import type { Route } from "./+types/$bookSlug.words";

type PendingAdvance = {
  opId: number;
  listKey: string;
  fromSlug: string;
  mode: "keep" | "autoRemoved";
  preSlugs: Set<string>;
  fallbackSlug: string | null;
  readyToFetch: boolean;
  fetchAttempts: number;
  fetchInFlight: boolean;
};

type UndoRecord = {
  opId: number;
  item: IWordRow;
  wasSelected: boolean;
  wasFlashRevealed: boolean;
  wasRowRevealed: boolean;
  wasRoundRemoved: boolean;
  didAddRoundRemoved: boolean;
  prevHadSessionReviewed: boolean;
  prevSessionReviewedOpId: number | undefined;
  prevHadConfirmedReviewed: boolean;
  didMarkReviewed: boolean;
  durationSec: number;
  durationDate: string;
  tokenPromise: Promise<IWordUndoPayload | null>;
};

const isConflictError = (err: unknown): boolean => {
  const code = (err as { data?: { code?: unknown } } | null)?.data?.code;
  return code === "CONFLICT";
};

export const meta = ({ loaderData }: Route.MetaArgs) => [
  { title: loaderData ? `${loaderData.bookName} · WordsFunny` : "WordsFunny" },
];

export const loader = async ({ params, context }: Route.LoaderArgs) => {
  const bookSlug = params.bookSlug ?? "";
  const db = context.cloudflare.db;
  const ctx = context.cloudflare.ctx;

  const [catalog, initialWordsPage] = await Promise.all([
    getBooksCatalog(db, ctx),
    getWordsPage(db, { bookSlug, tab: ListTabType.ALL, afterId: 0 }),
  ]);

  const book = catalog.find((b) => b.slug === bookSlug);
  if (!book) {
    throw new Response(null, { status: 404, statusText: "词书不存在" });
  }

  const firstSlug = initialWordsPage.items[0]?.slug ?? "";
  const initialWordBundle = firstSlug
    ? await getWordBundle(db, firstSlug, ctx)
    : null;

  return rrData(
    {
      bookSlug: book.slug,
      bookName: book.name,
      initialWordsPage,
      initialWordBundle,
      serverNowMs: Date.now(),
    },
    {
      headers: {
        "Set-Cookie": `${LAST_BOOK_COOKIE}=${encodeURIComponent(book.slug)}; Path=/; Max-Age=31536000; SameSite=Lax`,
      },
    },
  );
};

export default function PageWords({ loaderData }: Route.ComponentProps) {
  const {
    bookSlug,
    bookName,
    initialWordsPage,
    initialWordBundle,
    serverNowMs,
  } = loaderData;
  const queryClient = useQueryClient();
  const { allBooks, totalDue, todayDone, syncProgressFromServer } = useProgress();
  const isDesktop = useDesktopTwoPane();
  const { themeMode, setThemeMode } = useAppTheme();
  const { autoPlay, setAutoPlay } = useAutoPlay();
  const { mutateAsync: setWordDoneAsync } = useWordDoneMutation();
  const { mutateAsync: reviewWordAsync } = useWordReviewMutation();
  const { mutateAsync: undoWordAsync } = useWordUndoMutation();

  const [listTab, setListTab] = useAtom(listTabAtom);
  const [dueScope, setDueScope] = useAtom(dueScopeAtom);
  const [viewMode, setViewMode] = useAtom(viewModeAtom);
  const [hideMeaning, setHideMeaning] = useAtom(hideMeaningAtom);
  const [isSearchOpen, setIsSearchOpen] = useAtom(isSearchOpenAtom);
  const [searchInput, setSearchInput] = useAtom(searchWordAtom);
  const [searchScope, setSearchScope] = useAtom(searchScopeAtom);
  const [selectedSlug, setSelectedSlug] = useAtom(wordDetailSlugAtom);
  const [isWordDrawerOpen, setIsWordDrawerOpen] = useAtom(isWordDrawerOpenAtom);
  const [lightboxImage, setLightboxImage] = useAtom(lightboxImageAtom);
  const isBooksDrawerOpen = useAtomValue(isBooksDrawerOpenAtom);
  const isManageBooksModalOpen = useAtomValue(isManageBooksModalOpenAtom);
  const isStatsModalOpen = useAtomValue(isStatsModalOpenAtom);
  const setIsBooksDrawerOpen = useSetAtom(isBooksDrawerOpenAtom);
  const setIsStatsModalOpen = useSetAtom(isStatsModalOpenAtom);
  const setToast = useSetAtom(toastMessageAtom);

  const [revealedSlugs, setRevealedSlugs] = useState<Set<string>>(() => new Set());
  const [revealedFlashSlug, setRevealedFlashSlug] = useState<string | null>(
    null,
  );
  const [renderNowMs, setRenderNowMs] = useState<number>(serverNowMs);
  const [dueCutoffMs, setDueCutoffMs] = useState<number>(serverNowMs);
  const [dueScheduleTick, setDueScheduleTick] = useState(0);

  const searchRef = useRef<HTMLInputElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const detailScrollRef = useRef<HTMLElement>(null);
  const mobileDetailScrollRef = useRef<HTMLDivElement>(null);
  const lastAutoPlayedSlugRef = useRef<string>("");
  const sessionReviewedSlugsRef = useRef<Map<string, number>>(new Map());
  const confirmedReviewedSlugsRef = useRef<Set<string>>(new Set());
  const inFlightWordsRef = useRef<Set<string>>(new Set());
  const upcomingDueTimesRef = useRef<Set<number>>(new Set());
  const opIdRef = useRef(0);
  const pendingAdvanceRef = useRef<PendingAdvance | null>(null);
  const lastActivityMsRef = useRef<number>(0);
  const activeBufferMsRef = useRef<number>(0);
  const activeBufferDateRef = useRef<string>("");
  const [pendingAdvanceTick, setPendingAdvanceTick] = useState(0);
  const [undoRecord, setUndoRecord] = useState<UndoRecord | null>(null);
  const undoRecordRef = useRef<UndoRecord | null>(null);
  undoRecordRef.current = undoRecord;
  const [isUndoing, setIsUndoing] = useState(false);
  const isUndoingRef = useRef(false);
  const [flashRoundRemovedSlugs, setFlashRoundRemovedSlugs] = useState<
    Set<string>
  >(() => new Set());
  const flashRoundRemovedSlugsRef = useRef<Set<string>>(flashRoundRemovedSlugs);
  flashRoundRemovedSlugsRef.current = flashRoundRemovedSlugs;
  const [isFlashFocused, setIsFlashFocused] = useState(false);

  const ensureActiveBufferDay = useCallback((now: number) => {
    const todayKey = shanghaiStudyDateKey(now);
    if (activeBufferDateRef.current !== todayKey) {
      activeBufferDateRef.current = todayKey;
      activeBufferMsRef.current = 0;
      lastActivityMsRef.current = now;
      return true;
    }
    return false;
  }, []);

  const markStudyActivity = useCallback(() => {
    const now = Date.now();
    if (ensureActiveBufferDay(now)) return;
    const last = lastActivityMsRef.current;
    lastActivityMsRef.current = now;
    if (last <= 0) return;
    const gap = now - last;
    if (gap > 0 && gap <= 60_000) {
      activeBufferMsRef.current = Math.min(
        300_000,
        activeBufferMsRef.current + gap,
      );
    }
  }, [ensureActiveBufferDay]);

  const takeActiveDurationSec = useCallback(() => {
    markStudyActivity();
    const durationDate = activeBufferDateRef.current;
    const sec = Math.min(300, Math.floor(activeBufferMsRef.current / 1000));
    activeBufferMsRef.current -= sec * 1000;
    return { sec, durationDate };
  }, [markStudyActivity]);

  useEffect(() => {
    const now = Date.now();
    activeBufferDateRef.current = shanghaiStudyDateKey(now);
    lastActivityMsRef.current = now;
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        markStudyActivity();
      } else if (document.visibilityState === "visible") {
        const visibleNow = Date.now();
        ensureActiveBufferDay(visibleNow);
        lastActivityMsRef.current = visibleNow;
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [markStudyActivity, ensureActiveBufferDay]);

  const { searchWord } = useDebounceSearchWord();
  const isSearching = Boolean(searchWord);

  const currentBook = useMemo(
    () => allBooks.find((b) => b.slug === bookSlug),
    [allBooks, bookSlug],
  );
  const doneCount = currentBook?.doneCount ?? 0;
  const dueCount = currentBook?.dueCount ?? 0;
  const reviewCount = currentBook?.reviewCount ?? 0;
  const wordsCount = currentBook?.wordsCount ?? 0;
  const undoneCount = Math.max(0, wordsCount - doneCount - reviewCount);
  const progressPct =
    wordsCount > 0 ? Math.min(100, (doneCount / wordsCount) * 100) : 0;

  // Reset per-book local selection when navigating to another book
  useEffect(() => {
    const first = initialWordsPage.items[0]?.slug ?? "";
    setSelectedSlug(first);
    setRevealedSlugs(new Set());
    setRevealedFlashSlug(null);
    lastAutoPlayedSlugRef.current = "";
    pendingAdvanceRef.current = null;
    setRenderNowMs(Date.now());
  }, [bookSlug, initialWordsPage.items, setSelectedSlug]);

  useEffect(() => {
    undoRecordRef.current = null;
    setUndoRecord(null);
  }, [bookSlug]);

  const effectiveDueScope = listTab === ListTabType.DUE ? dueScope : "book";
  const activeListKey = isSearching
    ? `search:${searchScope}:${searchWord}:${bookSlug}`
    : `list:${bookSlug}:${listTab}:${effectiveDueScope}:${listTab === ListTabType.DUE ? dueCutoffMs : ""}`;

  useEffect(() => {
    pendingAdvanceRef.current = null;
  }, [activeListKey]);

  useEffect(() => {
    flashRoundRemovedSlugsRef.current = new Set();
    setFlashRoundRemovedSlugs((prev) => (prev.size === 0 ? prev : new Set()));
  }, [bookSlug, listTab, effectiveDueScope, isSearching]);

  const wordsQuery = useInfiniteQuery(
    trpcClient.loader.getWordsPage.infiniteQueryOptions(
      {
        bookSlug,
        tab: listTab,
        dueScope: effectiveDueScope,
        ...(listTab === ListTabType.DUE ? { dueBeforeMs: dueCutoffMs } : {}),
      },
      {
        initialCursor: 0,
        getNextPageParam: (lastPage) => lastPage.nextCursor,
        enabled: !isSearching,
        initialData:
          !isSearching && listTab === ListTabType.ALL
            ? {
                pages: [initialWordsPage],
                pageParams: [0],
              }
            : undefined,
      },
    ),
  );

  const searchQuery = useInfiniteQuery(
    trpcClient.loader.searchWords.infiniteQueryOptions(
      { keyword: searchWord, bookSlug, scope: searchScope },
      {
        initialCursor: 0,
        getNextPageParam: (lastPage) => lastPage.nextCursor,
        enabled: isSearching,
      },
    ),
  );

  const activeItems: IWordRow[] = useMemo(() => {
    if (isSearching) {
      return searchQuery.data?.pages.flatMap((p) => p.items) ?? [];
    }
    return wordsQuery.data?.pages.flatMap((p) => p.items) ?? [];
  }, [isSearching, searchQuery.data, wordsQuery.data]);

  const activeListQuery = isSearching ? searchQuery : wordsQuery;

  // Ensure a valid word is always selected for the desktop right pane / flashcard
  const effectiveSelectedSlug = useMemo(() => {
    if (selectedSlug && activeItems.some((i) => i.slug === selectedSlug)) {
      return selectedSlug;
    }
    return activeItems[0]?.slug ?? "";
  }, [selectedSlug, activeItems]);

  const selectedIndex = useMemo(
    () => activeItems.findIndex((i) => i.slug === effectiveSelectedSlug),
    [activeItems, effectiveSelectedSlug],
  );
  const selectedItem = selectedIndex >= 0 ? activeItems[selectedIndex] : null;
  const flashRevealed =
    Boolean(effectiveSelectedSlug) &&
    revealedFlashSlug === effectiveSelectedSlug;
  const hideTopChrome =
    viewMode === "flashcard" &&
    isFlashFocused &&
    Boolean(selectedItem) &&
    !isSearchOpen;

  useEffect(() => {
    if (viewMode !== "flashcard") {
      if (isFlashFocused) setIsFlashFocused(false);
      return;
    }
    const trulyEmpty =
      activeItems.length === 0 &&
      !activeListQuery.isFetching &&
      (!activeListQuery.hasNextPage || activeListQuery.isFetchNextPageError);
    if (trulyEmpty && isFlashFocused) {
      setIsFlashFocused(false);
    }
  }, [
    viewMode,
    isFlashFocused,
    activeItems.length,
    activeListQuery.isFetching,
    activeListQuery.hasNextPage,
    activeListQuery.isFetchNextPageError,
  ]);

  const liveTabTotal =
    listTab === ListTabType.ALL
      ? wordsCount
      : listTab === ListTabType.DONE
        ? doneCount
        : listTab === ListTabType.DUE
          ? dueScope === "all"
            ? totalDue
            : dueCount
          : undoneCount;
  const removedInRound = isSearching ? 0 : flashRoundRemovedSlugs.size;
  const flashDisplayTotal = isSearching
    ? activeItems.length
    : Math.max(
        removedInRound + activeItems.length,
        removedInRound + liveTabTotal,
      );
  const flashDisplayPosition =
    flashDisplayTotal > 0
      ? Math.min(
          flashDisplayTotal,
          removedInRound + Math.max(0, selectedIndex) + 1,
        )
      : 0;

  const bundleQuery = useQuery(
    trpcClient.loader.getWordBundle.queryOptions(
      { wordSlug: effectiveSelectedSlug },
      {
        enabled: Boolean(effectiveSelectedSlug),
        initialData:
          initialWordBundle &&
          effectiveSelectedSlug === initialWordBundle.word.slug
            ? initialWordBundle
            : undefined,
      },
    ),
  );

  // Reset detail pane scroll position and stop sentence audio when switching words, views, or closing drawer
  useEffect(() => {
    stopSentenceAudio();
    detailScrollRef.current?.scrollTo({ top: 0 });
    mobileDetailScrollRef.current?.scrollTo({ top: 0 });
  }, [effectiveSelectedSlug, viewMode]);

  useEffect(() => {
    if (!isDesktop && !isWordDrawerOpen) {
      stopSentenceAudio();
    }
  }, [isDesktop, isWordDrawerOpen]);

  useEffect(() => {
    return () => stopSentenceAudio();
  }, []);

  const prefetchWord = useCallback(
    (slug: string) => {
      if (!slug) return;
      void queryClient.prefetchQuery(
        trpcClient.loader.getWordBundle.queryOptions({ wordSlug: slug }),
      );
    },
    [queryClient],
  );

  const getCachedWordAudioUrl = useCallback(
    (slug: string, accent: "uk" | "us") => {
      const bundle = queryClient.getQueryData(
        trpcClient.loader.getWordBundle.queryOptions({ wordSlug: slug })
          .queryKey,
      );
      if (!bundle?.atlas) return null;
      return accent === "us"
        ? bundle.atlas.usAudioUrl
        : bundle.atlas.ukAudioUrl;
    },
    [queryClient],
  );

  // Prefetch next 3 words (bundles, images for 1..3, audio for 1..2) when selection moves
  useEffect(() => {
    if (selectedIndex < 0) return;
    let cancelled = false;
    const accent: "uk" | "us" = autoPlay === "us" ? "us" : "uk";
    for (const offset of [1, 2, 3]) {
      const target = activeItems[selectedIndex + offset];
      if (!target) continue;
      const queryOpts = trpcClient.loader.getWordBundle.queryOptions({
        wordSlug: target.slug,
      });
      void queryClient.prefetchQuery(queryOpts).then(() => {
        if (cancelled) return;
        const bundle = queryClient.getQueryData(queryOpts.queryKey);
        if (!bundle?.atlas) return;
        preloadImageUrl(bundle.atlas.illustrationUrl);
        if (offset <= 2) {
          preloadAudioUrl(
            accent === "us"
              ? bundle.atlas.usAudioUrl
              : bundle.atlas.ukAudioUrl,
          );
        }
      });
    }
    return () => {
      cancelled = true;
    };
  }, [selectedIndex, activeItems, autoPlay, queryClient]);

  // Auto-play pronunciation on word switch when enabled
  useEffect(() => {
    if (autoPlay === "off" || !selectedItem) return;
    if (lastAutoPlayedSlugRef.current === selectedItem.slug) return;
    if (lastAutoPlayedSlugRef.current === "") {
      lastAutoPlayedSlugRef.current = selectedItem.slug;
      return;
    }
    lastAutoPlayedSlugRef.current = selectedItem.slug;
    playWordAudio(
      selectedItem.word,
      autoPlay,
      getCachedWordAudioUrl(selectedItem.slug, autoPlay),
    );
  }, [autoPlay, selectedItem, getCachedWordAudioUrl]);

  // Reset mobile drawer flag when crossing into desktop two-pane layout
  useEffect(() => {
    if (isDesktop && isWordDrawerOpen) {
      setIsWordDrawerOpen(false);
    }
  }, [isDesktop, isWordDrawerOpen, setIsWordDrawerOpen]);

  // Schedule a single refresh timer for the earliest upcoming due word (<= 1h) or 04:00 study day rollover
  useEffect(() => {
    const now = Date.now();
    const nextBoundaryMs = nextStudyDayStartMs(now, 1);
    let earliestDue: number | null = null;
    for (const item of activeItems) {
      if (item.memoryStatus !== "review" || item.dueAt === null) continue;
      if (item.dueAt <= now) continue;
      const diff = item.dueAt - now;
      if (
        diff <= 3_600_000 &&
        (earliestDue === null || item.dueAt < earliestDue)
      ) {
        earliestDue = item.dueAt;
      }
    }
    for (const ts of upcomingDueTimesRef.current) {
      if (ts <= now) {
        upcomingDueTimesRef.current.delete(ts);
        continue;
      }
      if (ts - now <= 3_600_000 && (earliestDue === null || ts < earliestDue)) {
        earliestDue = ts;
      }
    }
    const targetAt =
      earliestDue !== null && earliestDue < nextBoundaryMs
        ? earliestDue
        : nextBoundaryMs;
    const delay = Math.max(200, targetAt - now + 250);
    const timer = window.setTimeout(() => {
      const firedAt = Date.now();
      for (const ts of upcomingDueTimesRef.current) {
        if (ts <= firedAt) upcomingDueTimesRef.current.delete(ts);
      }
      setRenderNowMs(firedAt);
      setDueCutoffMs(firedAt);
      void syncBooksWithGuard(queryClient, syncProgressFromServer, () => {
        const msg = "待复习状态刷新失败，请稍后重试";
        setToast(msg);
        window.setTimeout(() => {
          setToast((cur) => (cur === msg ? null : cur));
        }, 2200);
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
          return input?.tab === ListTabType.DUE;
        },
      });
    }, delay);
    return () => window.clearTimeout(timer);
  }, [
    activeItems,
    renderNowMs,
    dueScheduleTick,
    queryClient,
    syncProgressFromServer,
    setToast,
  ]);

  // Lightbox Escape handler (capture phase so it closes before drawers/search)
  useEffect(() => {
    if (!lightboxImage) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === "Escape") {
        e.stopPropagation();
        setLightboxImage(null);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [lightboxImage, setLightboxImage]);

  // Native IntersectionObserver for infinite scroll
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || viewMode !== "list") return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (
          entries.some((e) => e.isIntersecting) &&
          activeListQuery.hasNextPage &&
          !activeListQuery.isFetchingNextPage &&
          !activeListQuery.isFetchNextPageError
        ) {
          void activeListQuery.fetchNextPage();
        }
      },
      { rootMargin: "240px 0px" },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [viewMode, activeListQuery]);

  const remainingFlashItems =
    activeItems.length - (selectedIndex >= 0 ? selectedIndex : 0);
  useEffect(() => {
    if (viewMode !== "flashcard") return;
    if (
      !activeListQuery.hasNextPage ||
      activeListQuery.isFetchingNextPage ||
      activeListQuery.isFetchNextPageError
    ) {
      return;
    }
    if (activeItems.length === 0 || remainingFlashItems <= 5) {
      void activeListQuery.fetchNextPage();
    }
  }, [
    viewMode,
    activeItems.length,
    remainingFlashItems,
    activeListQuery.hasNextPage,
    activeListQuery.isFetchingNextPage,
    activeListQuery.isFetchNextPageError,
    activeListQuery.fetchNextPage,
  ]);

  // Advance to the next item once the mutation settles and the next page arrives
  useEffect(() => {
    const pending = pendingAdvanceRef.current;
    if (!pending) return;
    if (pending.listKey !== activeListKey) {
      pendingAdvanceRef.current = null;
      return;
    }

    const selectAndScroll = (slug: string, resetFlash: boolean) => {
      setSelectedSlug(slug);
      if (resetFlash) {
        setRevealedFlashSlug(null);
      }
      if (viewMode === "list") {
        window.requestAnimationFrame(() => {
          document
            .querySelector(`[data-word-slug="${slug}"]`)
            ?.scrollIntoView({ block: "nearest" });
        });
      }
    };

    if (pending.mode === "autoRemoved") {
      const nextItem = activeItems.find((i) => !pending.preSlugs.has(i.slug));
      if (nextItem) {
        pendingAdvanceRef.current = null;
        selectAndScroll(nextItem.slug, true);
        return;
      }
    } else {
      const prevIdx = activeItems.findIndex((i) => i.slug === pending.fromSlug);
      if (prevIdx < 0) {
        pendingAdvanceRef.current = null;
        return;
      }
      const nextItem = activeItems[prevIdx + 1];
      if (nextItem) {
        pendingAdvanceRef.current = null;
        selectAndScroll(nextItem.slug, true);
        return;
      }
    }

    if (!pending.readyToFetch) return;

    const settledWithoutMore =
      activeListQuery.isFetchNextPageError ||
      (!activeListQuery.hasNextPage &&
        !activeListQuery.isFetching &&
        !activeListQuery.isFetchingNextPage) ||
      (pending.fetchAttempts >= 2 &&
        !pending.fetchInFlight &&
        !activeListQuery.isFetching &&
        !activeListQuery.isFetchingNextPage);

    if (settledWithoutMore) {
      pendingAdvanceRef.current = null;
      if (pending.mode === "autoRemoved" && pending.fallbackSlug) {
        selectAndScroll(pending.fallbackSlug, false);
      }
      return;
    }

    if (
      activeListQuery.hasNextPage &&
      !activeListQuery.isFetching &&
      !activeListQuery.isFetchingNextPage &&
      !pending.fetchInFlight &&
      pending.fetchAttempts < 2
    ) {
      const opId = pending.opId;
      pending.fetchAttempts += 1;
      pending.fetchInFlight = true;
      void activeListQuery.fetchNextPage().finally(() => {
        if (pendingAdvanceRef.current?.opId === opId) {
          pendingAdvanceRef.current.fetchInFlight = false;
          setPendingAdvanceTick((n) => n + 1);
        }
      });
    }
  }, [
    pendingAdvanceTick,
    activeListKey,
    activeItems,
    activeListQuery.hasNextPage,
    activeListQuery.isFetching,
    activeListQuery.isFetchingNextPage,
    activeListQuery.isFetchNextPageError,
    activeListQuery.fetchNextPage,
    viewMode,
    setSelectedSlug,
  ]);

  const moveSelection = useCallback(
    (delta: number) => {
      if (activeItems.length === 0) return;
      markStudyActivity();
      pendingAdvanceRef.current = null;
      const cur = selectedIndex >= 0 ? selectedIndex : 0;
      if (
        delta > 0 &&
        cur === activeItems.length - 1 &&
        activeListQuery.hasNextPage &&
        !activeListQuery.isFetchNextPageError
      ) {
        pendingAdvanceRef.current = {
          opId: ++opIdRef.current,
          listKey: activeListKey,
          fromSlug: activeItems[cur].slug,
          mode: "keep",
          preSlugs: new Set(activeItems.map((i) => i.slug)),
          fallbackSlug: null,
          readyToFetch: true,
          fetchAttempts: 0,
          fetchInFlight: false,
        };
        setPendingAdvanceTick((n) => n + 1);
        return;
      }
      const next = Math.max(0, Math.min(activeItems.length - 1, cur + delta));
      const target = activeItems[next];
      if (!target) return;
      setSelectedSlug(target.slug);
      if (
        viewMode === "flashcard" &&
        delta < 0 &&
        sessionReviewedSlugsRef.current.has(target.slug)
      ) {
        setRevealedFlashSlug(target.slug);
      } else {
        setRevealedFlashSlug(null);
      }
      if (
        next >= activeItems.length - 3 &&
        activeListQuery.hasNextPage &&
        !activeListQuery.isFetchingNextPage &&
        !activeListQuery.isFetchNextPageError
      ) {
        void activeListQuery.fetchNextPage();
      }
      const rowEl = document.querySelector(`[data-word-slug="${target.slug}"]`);
      if (rowEl && viewMode === "list") {
        rowEl.scrollIntoView({ block: "nearest" });
      }
    },
    [
      activeItems,
      activeListKey,
      selectedIndex,
      activeListQuery,
      setSelectedSlug,
      viewMode,
      markStudyActivity,
    ],
  );

  const advanceAfterRemoval = useCallback(
    (item: IWordRow, autoRemoved: boolean, opId: number) => {
      setRevealedFlashSlug(null);
      const idx = activeItems.findIndex((i) => i.slug === item.slug);
      const canFetchNext =
        idx >= 0 &&
        idx === activeItems.length - 1 &&
        activeListQuery.hasNextPage &&
        !activeListQuery.isFetchNextPageError;
      if (autoRemoved) {
        if (canFetchNext) {
          pendingAdvanceRef.current = {
            opId,
            listKey: activeListKey,
            fromSlug: item.slug,
            mode: "autoRemoved",
            preSlugs: new Set(activeItems.map((i) => i.slug)),
            fallbackSlug: idx > 0 ? (activeItems[idx - 1]?.slug ?? null) : null,
            readyToFetch: false,
            fetchAttempts: 0,
            fetchInFlight: false,
          };
          return;
        }
        const nextTarget =
          (idx >= 0 ? activeItems[idx + 1] : undefined) ??
          (idx > 0 ? activeItems[idx - 1] : undefined);
        if (nextTarget) {
          setSelectedSlug(nextTarget.slug);
          if (viewMode === "list") {
            window.requestAnimationFrame(() => {
              document
                .querySelector(`[data-word-slug="${nextTarget.slug}"]`)
                ?.scrollIntoView({ block: "nearest" });
            });
          }
        }
      } else if (idx >= 0 && idx < activeItems.length - 1) {
        moveSelection(1);
      } else if (canFetchNext) {
        pendingAdvanceRef.current = {
          opId,
          listKey: activeListKey,
          fromSlug: item.slug,
          mode: "keep",
          preSlugs: new Set(activeItems.map((i) => i.slug)),
          fallbackSlug: null,
          readyToFetch: false,
          fetchAttempts: 0,
          fetchInFlight: false,
        };
      }
    },
    [
      activeItems,
      activeListKey,
      activeListQuery.hasNextPage,
      activeListQuery.isFetchNextPageError,
      setSelectedSlug,
      moveSelection,
      viewMode,
    ],
  );

  const toggleDoneForItem = useCallback(
    (item: IWordRow, advanceInFlashcard = false) => {
      const wordKey = item.word.trim().toLowerCase();
      if (inFlightWordsRef.current.has(wordKey)) return;
      const opId = ++opIdRef.current;
      inFlightWordsRef.current.add(wordKey);
      const wasSelected = item.slug === effectiveSelectedSlug;
      const wasFlashRevealed = revealedFlashSlug === item.slug;
      const wasRowRevealed = revealedSlugs.has(item.slug);
      const wasRoundRemoved = flashRoundRemovedSlugsRef.current.has(item.slug);
      const prevHadSessionReviewed = sessionReviewedSlugsRef.current.has(
        item.slug,
      );
      const prevSessionReviewedOpId = sessionReviewedSlugsRef.current.get(
        item.slug,
      );
      const prevHadConfirmedReviewed = confirmedReviewedSlugsRef.current.has(
        item.slug,
      );
      const nextDone = !item.isDone;
      if (nextDone) {
        sessionReviewedSlugsRef.current.set(item.slug, opId);
      }
      const autoRemoved =
        !isSearching &&
        ((listTab === ListTabType.UNDONE && nextDone) ||
          (listTab === ListTabType.DONE && !nextDone) ||
          listTab === ListTabType.DUE);
      const didAddRoundRemoved = autoRemoved && !wasRoundRemoved;
      if (didAddRoundRemoved) {
        const nextRef = new Set(flashRoundRemovedSlugsRef.current);
        nextRef.add(item.slug);
        flashRoundRemovedSlugsRef.current = nextRef;
        setFlashRoundRemovedSlugs((prev) => {
          if (prev.has(item.slug)) return prev;
          const next = new Set(prev);
          next.add(item.slug);
          return next;
        });
      }
      if (advanceInFlashcard) {
        advanceAfterRemoval(item, autoRemoved, opId);
      }
      if (viewMode === "flashcard" && !isSearchOpen) {
        setIsFlashFocused(true);
      }
      const taken = nextDone ? takeActiveDurationSec() : null;
      const durationSec = taken?.sec ?? 0;
      const durationDate = taken?.durationDate ?? "";
      const tokenPromise: Promise<IWordUndoPayload | null> = setWordDoneAsync({
        wordSlug: item.slug,
        done: nextDone,
        ...(durationSec > 0 ? { durationSec } : {}),
      })
        .then((res) => {
          if (nextDone) {
            confirmedReviewedSlugsRef.current.add(item.slug);
          }
          if (pendingAdvanceRef.current?.opId === opId) {
            pendingAdvanceRef.current.readyToFetch = true;
            setPendingAdvanceTick((n) => n + 1);
          }
          if (!res.undo) {
            if (undoRecordRef.current?.opId === opId) {
              undoRecordRef.current = null;
            }
            setUndoRecord((cur) => (cur?.opId === opId ? null : cur));
          }
          return res.undo ?? null;
        })
        .catch(() => {
          if (didAddRoundRemoved) {
            const nextRef = new Set(flashRoundRemovedSlugsRef.current);
            nextRef.delete(item.slug);
            flashRoundRemovedSlugsRef.current = nextRef;
            setFlashRoundRemovedSlugs((prev) => {
              if (!prev.has(item.slug)) return prev;
              const next = new Set(prev);
              next.delete(item.slug);
              return next;
            });
          }
          if (durationSec > 0) {
            const now = Date.now();
            if (durationDate === shanghaiStudyDateKey(now)) {
              ensureActiveBufferDay(now);
              activeBufferMsRef.current = Math.min(
                300_000,
                activeBufferMsRef.current + durationSec * 1000,
              );
            }
          }
          if (
            sessionReviewedSlugsRef.current.get(item.slug) === opId &&
            !confirmedReviewedSlugsRef.current.has(item.slug)
          ) {
            sessionReviewedSlugsRef.current.delete(item.slug);
          }
          if (pendingAdvanceRef.current?.opId === opId) {
            pendingAdvanceRef.current = null;
          }
          if (undoRecordRef.current?.opId === opId) {
            undoRecordRef.current = null;
          }
          setUndoRecord((cur) => (cur?.opId === opId ? null : cur));
          return null;
        })
        .finally(() => {
          inFlightWordsRef.current.delete(wordKey);
        });
      const nextUndoRecord: UndoRecord = {
        opId,
        item,
        wasSelected,
        wasFlashRevealed,
        wasRowRevealed,
        wasRoundRemoved,
        didAddRoundRemoved,
        prevHadSessionReviewed,
        prevSessionReviewedOpId,
        prevHadConfirmedReviewed,
        didMarkReviewed: nextDone,
        durationSec,
        durationDate,
        tokenPromise,
      };
      undoRecordRef.current = nextUndoRecord;
      setUndoRecord(nextUndoRecord);
    },
    [
      isSearching,
      isSearchOpen,
      viewMode,
      listTab,
      effectiveSelectedSlug,
      revealedFlashSlug,
      revealedSlugs,
      flashRoundRemovedSlugs,
      advanceAfterRemoval,
      setWordDoneAsync,
      takeActiveDurationSec,
      ensureActiveBufferDay,
    ],
  );

  const reviewForItem = useCallback(
    (item: IWordRow, grade: FsrsGrade, advanceInFlashcard = false) => {
      const wordKey = item.word.trim().toLowerCase();
      if (inFlightWordsRef.current.has(wordKey)) return;
      const opId = ++opIdRef.current;
      inFlightWordsRef.current.add(wordKey);
      const wasSelected = item.slug === effectiveSelectedSlug;
      const wasFlashRevealed = revealedFlashSlug === item.slug;
      const wasRowRevealed = revealedSlugs.has(item.slug);
      const wasRoundRemoved = flashRoundRemovedSlugsRef.current.has(item.slug);
      const prevHadSessionReviewed = sessionReviewedSlugsRef.current.has(
        item.slug,
      );
      const prevSessionReviewedOpId = sessionReviewedSlugsRef.current.get(
        item.slug,
      );
      const prevHadConfirmedReviewed = confirmedReviewedSlugsRef.current.has(
        item.slug,
      );
      sessionReviewedSlugsRef.current.set(item.slug, opId);
      const autoRemoved =
        !isSearching &&
        (listTab === ListTabType.UNDONE ||
          listTab === ListTabType.DUE ||
          (listTab === ListTabType.DONE && grade !== "good"));
      const didAddRoundRemoved = autoRemoved && !wasRoundRemoved;
      if (didAddRoundRemoved) {
        const nextRef = new Set(flashRoundRemovedSlugsRef.current);
        nextRef.add(item.slug);
        flashRoundRemovedSlugsRef.current = nextRef;
        setFlashRoundRemovedSlugs((prev) => {
          if (prev.has(item.slug)) return prev;
          const next = new Set(prev);
          next.add(item.slug);
          return next;
        });
      }
      if (advanceInFlashcard) {
        advanceAfterRemoval(item, autoRemoved, opId);
      }
      if (viewMode === "flashcard" && !isSearchOpen) {
        setIsFlashFocused(true);
      }
      const { sec: durationSec, durationDate } = takeActiveDurationSec();
      const tokenPromise: Promise<IWordUndoPayload | null> = reviewWordAsync({
        word: item.word,
        wordSlug: item.slug,
        grade,
        ...(durationSec > 0 ? { durationSec } : {}),
      })
        .then((res) => {
          confirmedReviewedSlugsRef.current.add(item.slug);
          if (
            res.memory.status === "review" &&
            res.memory.dueAt !== null &&
            res.memory.dueAt > Date.now() &&
            res.memory.dueAt - Date.now() <= 3_600_000
          ) {
            upcomingDueTimesRef.current.add(res.memory.dueAt);
            setDueScheduleTick((n) => n + 1);
          }
          if (pendingAdvanceRef.current?.opId === opId) {
            pendingAdvanceRef.current.readyToFetch = true;
            setPendingAdvanceTick((n) => n + 1);
          }
          if (!res.undo) {
            if (undoRecordRef.current?.opId === opId) {
              undoRecordRef.current = null;
            }
            setUndoRecord((cur) => (cur?.opId === opId ? null : cur));
          }
          return res.undo ?? null;
        })
        .catch(() => {
          if (didAddRoundRemoved) {
            const nextRef = new Set(flashRoundRemovedSlugsRef.current);
            nextRef.delete(item.slug);
            flashRoundRemovedSlugsRef.current = nextRef;
            setFlashRoundRemovedSlugs((prev) => {
              if (!prev.has(item.slug)) return prev;
              const next = new Set(prev);
              next.delete(item.slug);
              return next;
            });
          }
          if (durationSec > 0) {
            const now = Date.now();
            if (durationDate === shanghaiStudyDateKey(now)) {
              ensureActiveBufferDay(now);
              activeBufferMsRef.current = Math.min(
                300_000,
                activeBufferMsRef.current + durationSec * 1000,
              );
            }
          }
          if (
            sessionReviewedSlugsRef.current.get(item.slug) === opId &&
            !confirmedReviewedSlugsRef.current.has(item.slug)
          ) {
            sessionReviewedSlugsRef.current.delete(item.slug);
          }
          if (pendingAdvanceRef.current?.opId === opId) {
            pendingAdvanceRef.current = null;
          }
          if (undoRecordRef.current?.opId === opId) {
            undoRecordRef.current = null;
          }
          setUndoRecord((cur) => (cur?.opId === opId ? null : cur));
          return null;
        })
        .finally(() => {
          inFlightWordsRef.current.delete(wordKey);
        });
      const nextUndoRecord: UndoRecord = {
        opId,
        item,
        wasSelected,
        wasFlashRevealed,
        wasRowRevealed,
        wasRoundRemoved,
        didAddRoundRemoved,
        prevHadSessionReviewed,
        prevSessionReviewedOpId,
        prevHadConfirmedReviewed,
        didMarkReviewed: true,
        durationSec,
        durationDate,
        tokenPromise,
      };
      undoRecordRef.current = nextUndoRecord;
      setUndoRecord(nextUndoRecord);
    },
    [
      isSearching,
      isSearchOpen,
      viewMode,
      listTab,
      effectiveSelectedSlug,
      revealedFlashSlug,
      revealedSlugs,
      flashRoundRemovedSlugs,
      advanceAfterRemoval,
      reviewWordAsync,
      takeActiveDurationSec,
      ensureActiveBufferDay,
    ],
  );

  const handleUndo = useCallback(async () => {
    const record = undoRecordRef.current;
    if (!record || isUndoingRef.current) return;
    isUndoingRef.current = true;
    setIsUndoing(true);
    markStudyActivity();
    if (pendingAdvanceRef.current?.opId === record.opId) {
      pendingAdvanceRef.current = null;
    }

    const token = await record.tokenPromise;
    if (pendingAdvanceRef.current?.opId === record.opId) {
      pendingAdvanceRef.current = null;
    }

    if (undoRecordRef.current?.opId !== record.opId) {
      isUndoingRef.current = false;
      setIsUndoing(false);
      return;
    }

    if (!token) {
      undoRecordRef.current = null;
      setUndoRecord((cur) => (cur?.opId === record.opId ? null : cur));
      isUndoingRef.current = false;
      setIsUndoing(false);
      return;
    }

    const wordKey = record.item.word.trim().toLowerCase();
    if (inFlightWordsRef.current.has(wordKey)) {
      isUndoingRef.current = false;
      setIsUndoing(false);
      return;
    }
    inFlightWordsRef.current.add(wordKey);

    const restoreSessionFlags = () => {
      if (
        record.prevHadSessionReviewed &&
        record.prevSessionReviewedOpId !== undefined
      ) {
        sessionReviewedSlugsRef.current.set(
          record.item.slug,
          record.prevSessionReviewedOpId,
        );
      } else {
        sessionReviewedSlugsRef.current.delete(record.item.slug);
      }
      if (record.prevHadConfirmedReviewed) {
        confirmedReviewedSlugsRef.current.add(record.item.slug);
      } else {
        confirmedReviewedSlugsRef.current.delete(record.item.slug);
      }
    };

    const restoreUiFocusAndReveal = () => {
      if (record.didAddRoundRemoved && !record.wasRoundRemoved) {
        const nextRef = new Set(flashRoundRemovedSlugsRef.current);
        nextRef.delete(record.item.slug);
        flashRoundRemovedSlugsRef.current = nextRef;
        setFlashRoundRemovedSlugs((prev) => {
          if (!prev.has(record.item.slug)) return prev;
          const next = new Set(prev);
          next.delete(record.item.slug);
          return next;
        });
      }
      setRevealedSlugs((prev) => {
        const has = prev.has(record.item.slug);
        if (has === record.wasRowRevealed) return prev;
        const next = new Set(prev);
        if (record.wasRowRevealed) next.add(record.item.slug);
        else next.delete(record.item.slug);
        return next;
      });
      if (record.wasSelected) {
        setSelectedSlug(record.item.slug);
        setRevealedFlashSlug(record.wasFlashRevealed ? record.item.slug : null);
        if (viewMode === "list") {
          window.requestAnimationFrame(() => {
            document
              .querySelector(`[data-word-slug="${record.item.slug}"]`)
              ?.scrollIntoView({ block: "nearest" });
          });
        }
      }
    };

    let restoredDurationMs = 0;
    try {
      restoreSessionFlags();
      const p = undoWordAsync(token);
      restoreUiFocusAndReveal();
      if (record.durationSec > 0) {
        const now = Date.now();
        if (record.durationDate === shanghaiStudyDateKey(now)) {
          ensureActiveBufferDay(now);
          const nextBufferMs = Math.min(
            300_000,
            activeBufferMsRef.current + record.durationSec * 1000,
          );
          restoredDurationMs = nextBufferMs - activeBufferMsRef.current;
          activeBufferMsRef.current = nextBufferMs;
        }
      }
      await p;
      if (undoRecordRef.current?.opId === record.opId) {
        undoRecordRef.current = null;
      }
      setUndoRecord((cur) => (cur?.opId === record.opId ? null : cur));
      if (viewMode === "list" && record.wasSelected) {
        window.requestAnimationFrame(() => {
          document
            .querySelector(`[data-word-slug="${record.item.slug}"]`)
            ?.scrollIntoView({ block: "nearest" });
        });
      }
    } catch (err) {
      if (
        restoredDurationMs > 0 &&
        record.durationDate === shanghaiStudyDateKey(Date.now())
      ) {
        activeBufferMsRef.current = Math.max(
          0,
          activeBufferMsRef.current - restoredDurationMs,
        );
      }
      if (isConflictError(err)) {
        if (undoRecordRef.current?.opId === record.opId) {
          undoRecordRef.current = null;
        }
        setUndoRecord((cur) => (cur?.opId === record.opId ? null : cur));
      } else {
        if (record.didAddRoundRemoved && !record.wasRoundRemoved) {
          const nextRef = new Set(flashRoundRemovedSlugsRef.current);
          nextRef.add(record.item.slug);
          flashRoundRemovedSlugsRef.current = nextRef;
          setFlashRoundRemovedSlugs((prev) => {
            if (prev.has(record.item.slug)) return prev;
            const next = new Set(prev);
            next.add(record.item.slug);
            return next;
          });
        }
        if (record.didMarkReviewed) {
          sessionReviewedSlugsRef.current.set(record.item.slug, record.opId);
          confirmedReviewedSlugsRef.current.add(record.item.slug);
        }
      }
    } finally {
      inFlightWordsRef.current.delete(wordKey);
      isUndoingRef.current = false;
      setIsUndoing(false);
    }
  }, [
    markStudyActivity,
    setSelectedSlug,
    viewMode,
    undoWordAsync,
    ensureActiveBufferDay,
  ]);

  const handleSelectRow = useCallback(
    (item: IWordRow) => {
      markStudyActivity();
      pendingAdvanceRef.current = null;
      setSelectedSlug(item.slug);
      if (!isDesktop) setIsWordDrawerOpen(true);
    },
    [isDesktop, setIsWordDrawerOpen, setSelectedSlug, markStudyActivity],
  );

  const handleReviewRow = useCallback(
    (item: IWordRow, grade: FsrsGrade) => {
      reviewForItem(item, grade, false);
    },
    [reviewForItem],
  );

  const handleToggleDoneRow = useCallback(
    (item: IWordRow) => {
      toggleDoneForItem(item, false);
    },
    [toggleDoneForItem],
  );

  const handleRevealRow = useCallback(
    (slug: string) => {
      markStudyActivity();
      setRevealedSlugs((prev) => {
        if (prev.has(slug)) return prev;
        const next = new Set(prev);
        next.add(slug);
        return next;
      });
    },
    [markStudyActivity],
  );

  const handleSelectTab = useCallback(
    (tab: ListTabType) => {
      markStudyActivity();
      if (tab === ListTabType.DUE && listTab !== ListTabType.DUE) {
        setDueCutoffMs(Date.now());
      }
      setRevealedFlashSlug(null);
      setListTab(tab);
    },
    [listTab, markStudyActivity, setListTab],
  );

  const handleSelectDueScope = useCallback(
    (scope: DueScope) => {
      markStudyActivity();
      if (dueScope !== scope) {
        setDueCutoffMs(Date.now());
      }
      setRevealedFlashSlug(null);
      setDueScope(scope);
    },
    [dueScope, markStudyActivity, setDueScope],
  );

  // Focus search bar when opened
  useEffect(() => {
    if (isSearchOpen) {
      window.setTimeout(() => searchRef.current?.focus(), 0);
    }
  }, [isSearchOpen]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.altKey) {
        return;
      }
      if (
        lightboxImage ||
        isBooksDrawerOpen ||
        isManageBooksModalOpen ||
        isStatsModalOpen
      ) {
        return;
      }

      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const inInput =
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        Boolean(target?.isContentEditable);

      const isModZ =
        (e.metaKey || e.ctrlKey) &&
        !e.shiftKey &&
        (e.key === "z" || e.key === "Z");
      if (isModZ) {
        if (inInput || e.repeat || !undoRecordRef.current) return;
        e.preventDefault();
        void handleUndo();
        return;
      }

      if (e.metaKey || e.ctrlKey) {
        return;
      }

      if (e.key === "Escape") {
        if (isWordDrawerOpen) {
          setIsWordDrawerOpen(false);
          return;
        }
        if (isSearchOpen) {
          setSearchInput("");
          setIsSearchOpen(false);
          return;
        }
        if (viewMode === "flashcard" && isFlashFocused) {
          setIsFlashFocused(false);
          return;
        }
        return;
      }

      if (inInput || (!isDesktop && isWordDrawerOpen)) return;

      if (e.key === "z" || e.key === "Z") {
        if (e.repeat || !undoRecordRef.current) return;
        e.preventDefault();
        void handleUndo();
        return;
      }

      if (e.key === "/") {
        e.preventDefault();
        if (isFlashFocused) setIsFlashFocused(false);
        setIsSearchOpen(true);
        window.setTimeout(() => searchRef.current?.focus(), 0);
        return;
      }
      if (e.key === "j" || e.key === "J" || e.key === "ArrowDown") {
        e.preventDefault();
        moveSelection(1);
        return;
      }
      if (e.key === "k" || e.key === "K" || e.key === "ArrowUp") {
        e.preventDefault();
        moveSelection(-1);
        return;
      }
      if (e.key === "h" || e.key === "H") {
        if (e.repeat) return;
        e.preventDefault();
        markStudyActivity();
        setHideMeaning((prev) => !prev);
        setRevealedSlugs(new Set());
        return;
      }
      if (e.key === "f" || e.key === "F" || e.key === "4" || e.key === "m" || e.key === "M") {
        if (e.repeat || !selectedItem) return;
        e.preventDefault();
        toggleDoneForItem(selectedItem, true);
        return;
      }
      if (
        e.key === "a" ||
        e.key === "A" ||
        e.key === "1" ||
        e.key === "s" ||
        e.key === "S" ||
        e.key === "2" ||
        e.key === "d" ||
        e.key === "D" ||
        e.key === "3"
      ) {
        if (e.repeat || !selectedItem) return;
        e.preventDefault();
        const lowerKey = e.key.toLowerCase();
        const grade: FsrsGrade =
          lowerKey === "a" || lowerKey === "1"
            ? "again"
            : lowerKey === "s" || lowerKey === "2"
              ? "hard"
              : "good";
        reviewForItem(selectedItem, grade, true);
        return;
      }
      if (e.key === " ") {
        if (
          tag === "BUTTON" ||
          tag === "A" ||
          tag === "SUMMARY" ||
          Boolean(
            target?.closest(
              'button, a, summary, [role="button"], [role="checkbox"]',
            ),
          )
        ) {
          return;
        }
        if (!selectedItem) return;
        e.preventDefault();
        markStudyActivity();
        if (viewMode === "flashcard") {
          if (!isSearchOpen) {
            setIsFlashFocused(true);
          }
          if (!flashRevealed) {
            setRevealedFlashSlug(effectiveSelectedSlug);
          }
        } else if (hideMeaning) {
          setRevealedSlugs((prev) => {
            const next = new Set(prev);
            next.add(selectedItem.slug);
            return next;
          });
        }
        const accent = autoPlay === "us" ? "us" : "uk";
        playWordAudio(
          selectedItem.word,
          accent,
          getCachedWordAudioUrl(selectedItem.slug, accent),
        );
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    lightboxImage,
    isBooksDrawerOpen,
    isManageBooksModalOpen,
    isStatsModalOpen,
    isDesktop,
    isWordDrawerOpen,
    isSearchOpen,
    isFlashFocused,
    moveSelection,
    selectedItem,
    effectiveSelectedSlug,
    viewMode,
    flashRevealed,
    hideMeaning,
    autoPlay,
    getCachedWordAudioUrl,
    setHideMeaning,
    setIsSearchOpen,
    setIsWordDrawerOpen,
    setSearchInput,
    toggleDoneForItem,
    reviewForItem,
    handleUndo,
    markStudyActivity,
  ]);

  const showBookNameInRow =
    (isSearching && searchScope === "all") ||
    (!isSearching && listTab === ListTabType.DUE && dueScope === "all");

  const activeTabCountLabel =
    listTab === ListTabType.ALL
      ? `${wordsCount} 词`
      : listTab === ListTabType.DONE
        ? `${doneCount} 词`
        : listTab === ListTabType.DUE
          ? `${dueScope === "all" ? totalDue : dueCount} 词`
          : `${undoneCount} 词`;

  return (
    <div
      className="wf-app-shell flex flex-col overflow-hidden"
      style={{ backgroundColor: "var(--bg)", color: "var(--fg)" }}
    >
      {!hideTopChrome ? (
        <>
          {/* Top compact workspace bar */}
          <header
            className="shrink-0 border-b"
            style={{
              backgroundColor: "var(--surface)",
              borderColor: "var(--border)",
            }}
          >
            <div className="flex h-14 items-center justify-between gap-2 px-2.5 min-[640px]:gap-3 min-[640px]:px-3 min-[960px]:px-5">
              <div className="flex min-w-0 items-center gap-2.5">
                <button
                  type="button"
                  className="wf-btn h-9 min-w-0 shrink px-2 min-[640px]:px-2.5"
                  onClick={() => setIsBooksDrawerOpen(true)}
                  aria-label="切换词书"
                >
                  <BookOpen size={15} strokeWidth={1.7} aria-hidden="true" />
                  <span className="max-w-[92px] truncate min-[640px]:max-w-[220px]">
                    {bookName}
                  </span>
                </button>

                <div className="hidden items-center gap-2.5 min-[640px]:flex">
                  <div
                    className="h-[4px] w-20 overflow-hidden rounded-full min-[960px]:w-28"
                    style={{ backgroundColor: "var(--surface-subtle)" }}
                    aria-hidden="true"
                  >
                    <div
                      className="h-full transition-[width] duration-200 ease-[var(--ease-out)]"
                      style={{
                        width: `${progressPct}%`,
                        backgroundColor: "var(--accent)",
                      }}
                    />
                  </div>
                  <span
                    className="wf-tabular text-[13px] whitespace-nowrap"
                    style={{ color: "var(--muted)" }}
                  >
                    {doneCount} / {wordsCount}
                  </span>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1 min-[640px]:gap-1.5">
                <button
                  type="button"
                  className="wf-btn wf-tabular hidden h-8 px-2.5 min-[640px]:inline-flex"
                  style={
                    todayDone > 0
                      ? {
                          color: "var(--fg)",
                          borderColor:
                            "color-mix(in srgb, var(--accent) 24%, var(--border))",
                        }
                      : {
                          color: "var(--muted)",
                        }
                  }
                  aria-label={`今日已背 ${todayDone} 词，点击查看统计`}
                  title="查看学习统计"
                  onClick={() => setIsStatsModalOpen(true)}
                >
                  {`今日 ${todayDone}`}
                </button>

                {totalDue > 0 ? (
                  <button
                    type="button"
                    className={`wf-btn wf-tabular hidden h-8 px-2.5 min-[640px]:inline-flex ${
                      !isSearching &&
                      listTab === ListTabType.DUE &&
                      dueScope === "all"
                        ? "wf-btn-primary"
                        : ""
                    }`}
                    style={
                      !isSearching &&
                      listTab === ListTabType.DUE &&
                      dueScope === "all"
                        ? undefined
                        : {
                            color: "var(--accent)",
                            borderColor:
                              "color-mix(in srgb, var(--accent) 32%, var(--border))",
                          }
                    }
                    aria-label={`查看全库 ${totalDue} 个待复习单词`}
                    onClick={() => {
                      setSearchInput("");
                      setIsSearchOpen(false);
                      setDueCutoffMs(Date.now());
                      setRevealedFlashSlug(null);
                      setListTab(ListTabType.DUE);
                      setDueScope("all");
                    }}
                  >
                    {`待复习 ${totalDue}`}
                  </button>
                ) : null}

                <button
                  type="button"
                  className={`wf-icon-btn h-8 w-8 min-[640px]:h-[34px] min-[640px]:w-[34px] ${isSearchOpen ? "wf-icon-btn-active" : ""}`}
                  aria-label="搜索单词"
                  title="搜索单词 (/)"
                  onClick={() => setIsSearchOpen((v) => !v)}
                >
                  <Search size={17} strokeWidth={1.7} />
                </button>

                {viewMode === "list" ? (
                  <button
                    type="button"
                    className={`wf-icon-btn h-8 w-8 min-[640px]:h-[34px] min-[640px]:w-[34px] ${hideMeaning ? "wf-icon-btn-active" : ""}`}
                    aria-label={hideMeaning ? "显示释义" : "遮罩自测"}
                    aria-pressed={hideMeaning}
                    title={hideMeaning ? "显示列表释义 (H)" : "遮罩释义自测 (H)"}
                    onClick={() => {
                      markStudyActivity();
                      setHideMeaning((prev) => !prev);
                      setRevealedSlugs(new Set());
                    }}
                  >
                    {hideMeaning ? (
                      <EyeOff size={17} strokeWidth={1.7} />
                    ) : (
                      <Eye size={17} strokeWidth={1.7} />
                    )}
                  </button>
                ) : null}

            <div className="wf-segmented" role="group" aria-label="视图模式">
              <button
                type="button"
                aria-pressed={viewMode === "list"}
                onClick={() => setViewMode("list")}
              >
                列表
              </button>
              <button
                type="button"
                aria-pressed={viewMode === "flashcard"}
                onClick={() => {
                  setViewMode("flashcard");
                  setRevealedFlashSlug(null);
                }}
              >
                闪卡
              </button>
            </div>

            <button
              type="button"
              className="wf-icon-btn h-8 w-8 min-[640px]:h-[34px] min-[640px]:w-[34px]"
              aria-label="学习统计与设置"
              title="学习统计与设置"
              onClick={() => setIsStatsModalOpen(true)}
            >
              <BarChart2 size={17} strokeWidth={1.7} />
            </button>
          </div>
        </div>

        {/* Inline expandable search bar */}
        {isSearchOpen ? (
          <div
            className="flex flex-wrap items-center gap-2 border-t px-3 py-2 min-[960px]:px-5"
            style={{
              backgroundColor: "var(--bg)",
              borderColor: "var(--border)",
            }}
          >
            <div
              className="wf-input-wrap flex h-9 min-w-[180px] flex-1 items-center gap-2 rounded-lg border px-2.5"
              style={{
                backgroundColor: "var(--surface)",
                borderColor: "var(--border-strong)",
              }}
            >
              <Search
                size={15}
                strokeWidth={1.7}
                style={{ color: "var(--muted)" }}
                aria-hidden="true"
              />
              <input
                ref={searchRef}
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="输入英文前缀或中文释义"
                autoComplete="off"
                className="w-full min-w-0 bg-transparent text-[15px] outline-none"
                style={{ color: "var(--fg)" }}
                aria-label="搜索英文或中文释义"
              />
              {searchInput ? (
                <button
                  type="button"
                  className="wf-icon-btn h-6 w-6"
                  aria-label="清空搜索"
                  onClick={() => {
                    setSearchInput("");
                    searchRef.current?.focus();
                  }}
                >
                  <X size={14} strokeWidth={1.7} />
                </button>
              ) : null}
            </div>

            <div className="wf-segmented" role="group" aria-label="搜索范围">
              <button
                type="button"
                aria-pressed={searchScope === "book"}
                onClick={() => setSearchScope("book")}
              >
                当前词书
              </button>
              <button
                type="button"
                aria-pressed={searchScope === "all"}
                onClick={() => setSearchScope("all")}
              >
                全库
              </button>
            </div>

            <button
              type="button"
              className="wf-btn h-9"
              onClick={() => {
                setSearchInput("");
                setIsSearchOpen(false);
              }}
            >
              取消
            </button>
          </div>
        ) : null}
      </header>

      {/* Global status filter bar shared across List and Flashcard modes */}
      <div
        className="shrink-0 border-b px-2.5 py-1.5 min-[640px]:px-3 min-[640px]:py-2 min-[960px]:px-5"
        style={{
          backgroundColor: "var(--surface)",
          borderColor: "var(--border)",
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          {!isSearching ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <div
                  className="wf-segmented"
                  role="tablist"
                  aria-label="单词状态筛选"
                >
                  {(
                    [
                      [ListTabType.ALL, "全部"],
                      [ListTabType.UNDONE, "未学"],
                      [ListTabType.DUE, "待复习"],
                      [ListTabType.DONE, "已掌握"],
                    ] as const
                  ).map(([tab, label]) => (
                    <button
                      key={tab}
                      type="button"
                      role="tab"
                      aria-selected={listTab === tab}
                      onClick={() => handleSelectTab(tab)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {listTab === ListTabType.DUE ? (
                  <div
                    className="wf-segmented wf-tabular"
                    role="group"
                    aria-label="待复习范围"
                  >
                    <button
                      type="button"
                      aria-pressed={dueScope === "book"}
                      onClick={() => handleSelectDueScope("book")}
                    >
                      {`当前词书 (${dueCount})`}
                    </button>
                    <button
                      type="button"
                      aria-pressed={dueScope === "all"}
                      onClick={() => handleSelectDueScope("all")}
                    >
                      {`全库 (${totalDue})`}
                    </button>
                  </div>
                ) : null}
              </div>
              {(() => {
                const showSubHeaderUndo =
                  Boolean(undoRecord) &&
                  ((viewMode === "list" && !isDesktop) ||
                    (viewMode === "flashcard" && !selectedItem));
                const showTabCount = listTab !== ListTabType.DUE;
                if (!showSubHeaderUndo && !showTabCount) return null;
                return (
                  <div className="flex items-center gap-1.5">
                    {showSubHeaderUndo ? (
                      <button
                        type="button"
                        className="wf-icon-btn h-7 w-7 opacity-70 transition-opacity hover:opacity-100 disabled:opacity-40"
                        disabled={isUndoing}
                        title="撤销上一步 (Z)"
                        aria-label="撤销上一步操作（快捷键 Z 或 Ctrl+Z）"
                        onClick={() => void handleUndo()}
                      >
                        <Undo2 size={14} strokeWidth={1.7} aria-hidden="true" />
                      </button>
                    ) : null}
                    {showTabCount ? (
                      <span
                        className="wf-tabular text-[13px] whitespace-nowrap"
                        style={{ color: "var(--muted)" }}
                      >
                        {activeTabCountLabel}
                      </span>
                    ) : null}
                  </div>
                );
              })()}
            </>
          ) : (
            <>
              <span
                className="min-w-0 truncate text-[13px]"
                style={{ color: "var(--muted)" }}
              >
                {searchScope === "book" ? "当前词书检索" : "全库检索"}「
                {searchWord}」
              </span>
              <div className="flex items-center gap-1.5">
                {Boolean(undoRecord) &&
                ((viewMode === "list" && !isDesktop) ||
                  (viewMode === "flashcard" && !selectedItem)) ? (
                  <button
                    type="button"
                    className="wf-icon-btn h-7 w-7 opacity-70 transition-opacity hover:opacity-100 disabled:opacity-40"
                    disabled={isUndoing}
                    title="撤销上一步 (Z)"
                    aria-label="撤销上一步操作（快捷键 Z 或 Ctrl+Z）"
                    onClick={() => void handleUndo()}
                  >
                    <Undo2 size={14} strokeWidth={1.7} aria-hidden="true" />
                  </button>
                ) : null}
                <span
                  className="wf-tabular text-[13px] whitespace-nowrap"
                  style={{ color: "var(--muted)" }}
                >
                  已显示 {activeItems.length} 条
                </span>
              </div>
            </>
          )}
        </div>
      </div>
        </>
      ) : null}

      {/* Main workspace: two-pane at >= 960px, single-pane + bottom drawer below 960px */}
      <main className="flex min-h-0 flex-1 overflow-hidden">
        {viewMode === "flashcard" ? (
          <section className="h-full w-full overflow-hidden">
            <FlashcardView
              item={selectedItem}
              bundle={bundleQuery.data}
              isBundleLoading={bundleQuery.isFetching}
              isBundleError={bundleQuery.isError}
              nowMs={renderNowMs}
              preferredAccent={autoPlay === "us" ? "us" : "uk"}
              onRetryBundle={() => void bundleQuery.refetch()}
              index={Math.max(0, selectedIndex)}
              total={activeItems.length}
              hasNextPage={activeListQuery.hasNextPage}
              isFetchNextPageError={activeListQuery.isFetchNextPageError}
              onRetryNextPage={() => void activeListQuery.fetchNextPage()}
              revealed={flashRevealed}
              onReveal={() => {
                markStudyActivity();
                if (!isSearchOpen) setIsFlashFocused(true);
                setRevealedFlashSlug(effectiveSelectedSlug);
              }}
              onPrev={() => moveSelection(-1)}
              onNext={() => moveSelection(1)}
              onReview={(grade) => {
                if (selectedItem) reviewForItem(selectedItem, grade, true);
              }}
              onToggleDoneAndAdvance={() => {
                if (selectedItem) toggleDoneForItem(selectedItem, true);
              }}
              canUndo={Boolean(undoRecord)}
              isUndoing={isUndoing}
              onUndo={() => void handleUndo()}
              isFocused={hideTopChrome}
              onToggleFocus={() => setIsFlashFocused((v) => !v)}
              displayPosition={flashDisplayPosition}
              displayTotal={flashDisplayTotal}
              listTab={listTab}
              dueScope={dueScope}
              dueCount={dueCount}
              totalDue={totalDue}
              onSwitchToAllDue={() => handleSelectDueScope("all")}
              isSearching={isSearching}
              showBookName={showBookNameInRow}
              isListFetching={activeListQuery.isFetching}
              isListError={activeListQuery.isError}
              onRetryList={() => void activeListQuery.refetch()}
            />
          </section>
        ) : (
          <>
            <section
              className="flex h-full w-full min-w-0 flex-col border-r min-[960px]:w-[400px] min-[960px]:shrink-0 min-[1280px]:w-[440px]"
              style={{
                backgroundColor: "var(--surface)",
                borderColor: "var(--border)",
              }}
            >
              <div className="wf-scroll flex-1">
                {activeItems.length === 0 ? (
                  activeListQuery.isError ? (
                    <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
                      <p className="text-[15px]" style={{ color: "var(--muted)" }}>
                        {isSearching ? "搜索失败，请重试" : "加载单词列表失败"}
                      </p>
                      <button
                        type="button"
                        className="wf-btn"
                        onClick={() => void activeListQuery.refetch()}
                      >
                        重试
                      </button>
                    </div>
                  ) : (
                    <div
                      className="px-6 py-16 text-center text-[15px]"
                      style={{ color: "var(--muted)" }}
                    >
                      {activeListQuery.isFetching
                        ? "正在查询..."
                        : isSearching
                          ? "未找到匹配的单词或释义"
                          : listTab === ListTabType.DONE
                            ? "还没有已掌握的单词"
                            : listTab === ListTabType.DUE
                              ? dueScope === "all"
                                ? "全库暂时没有待复习的单词"
                                : "当前词书暂时没有待复习的单词"
                              : listTab === ListTabType.UNDONE
                                ? "当前词书已全部学完或加入复习"
                                : "当前列表为空"}
                    </div>
                  )
                ) : (
                  <div>
                    {activeItems.map((item) => (
                      <div key={item.slug} data-word-slug={item.slug}>
                        <WordListRow
                          item={item}
                          selected={item.slug === effectiveSelectedSlug}
                          hideMeaning={hideMeaning}
                          revealed={revealedSlugs.has(item.slug)}
                          showBookName={showBookNameInRow}
                          nowMs={renderNowMs}
                          onSelect={handleSelectRow}
                          onPrefetch={prefetchWord}
                          onReview={handleReviewRow}
                          onToggleDone={handleToggleDoneRow}
                          onReveal={handleRevealRow}
                        />
                      </div>
                    ))}
                    <div
                      ref={sentinelRef}
                      className="wf-tabular flex items-center justify-center gap-2 pt-5 pb-[calc(env(safe-area-inset-bottom)+20px)] text-center text-[13px]"
                      style={{ color: "var(--muted)" }}
                    >
                      {activeListQuery.isFetchingNextPage ? (
                        "加载更多..."
                      ) : activeListQuery.isFetchNextPageError ? (
                        <>
                          <span>加载更多失败</span>
                          <button
                            type="button"
                            className="wf-btn h-8"
                            onClick={() => void activeListQuery.fetchNextPage()}
                          >
                            重试
                          </button>
                        </>
                      ) : activeListQuery.hasNextPage ? (
                        `已显示 ${activeItems.length} 词，继续下滑加载`
                      ) : (
                        `已显示全部 ${activeItems.length} 词`
                      )}
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* Persistent right dictionary pane on >= 960px */}
            <section
              ref={detailScrollRef}
              className="wf-scroll hidden h-full min-w-0 flex-1 min-[960px]:block"
              style={{ backgroundColor: "var(--bg)" }}
              aria-label="单词详情"
            >
              <WordDetailView
                bundle={bundleQuery.data}
                isLoading={bundleQuery.isFetching}
                isError={bundleQuery.isError}
                nowMs={renderNowMs}
                preferredAccent={autoPlay === "us" ? "us" : "uk"}
                onRetry={() => void bundleQuery.refetch()}
                onReview={(grade) => {
                  if (selectedItem) reviewForItem(selectedItem, grade, true);
                }}
                onToggleDone={() => {
                  if (selectedItem) toggleDoneForItem(selectedItem, true);
                }}
                canUndo={Boolean(undoRecord)}
                isUndoing={isUndoing}
                onUndo={() => void handleUndo()}
              />
            </section>
          </>
        )}
      </main>

      {/* Mobile bottom detail drawer (< 960px) */}
      {!isDesktop && isWordDrawerOpen && viewMode === "list" ? (
        <div
          className="fixed inset-0 z-30 flex items-end min-[960px]:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="单词详情"
        >
          <div
            className="absolute inset-0"
            style={{ backgroundColor: "var(--scrim)" }}
            onClick={() => setIsWordDrawerOpen(false)}
          />
          <div
            ref={mobileDetailScrollRef}
            className="wf-scroll relative z-10 h-[84dvh] w-full rounded-t-2xl border-t"
            style={{
              backgroundColor: "var(--surface)",
              borderColor: "var(--border-strong)",
              boxShadow: "var(--shadow-overlay)",
            }}
          >
            <WordDetailView
              bundle={bundleQuery.data}
              isLoading={bundleQuery.isFetching}
              isError={bundleQuery.isError}
              nowMs={renderNowMs}
              preferredAccent={autoPlay === "us" ? "us" : "uk"}
              onRetry={() => void bundleQuery.refetch()}
              onReview={(grade) => {
                if (selectedItem) reviewForItem(selectedItem, grade, true);
              }}
              onToggleDone={() => {
                if (selectedItem) toggleDoneForItem(selectedItem, true);
              }}
              onCloseDrawer={() => setIsWordDrawerOpen(false)}
              canUndo={Boolean(undoRecord)}
              isUndoing={isUndoing}
              onUndo={() => void handleUndo()}
            />
          </div>
        </div>
      ) : null}

      {/* High-resolution illustration lightbox */}
      {lightboxImage ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 pb-[calc(env(safe-area-inset-bottom)+16px)]"
          role="dialog"
          aria-modal="true"
          aria-label={`${lightboxImage.word} 插画大图`}
        >
          <div
            className="absolute inset-0"
            style={{ backgroundColor: "var(--scrim)" }}
            onClick={() => setLightboxImage(null)}
          />
          <div className="relative z-10 flex max-w-full flex-col items-center gap-3">
            <img
              src={lightboxImage.url}
              alt={`${lightboxImage.word} 高清记忆插画`}
              width={512}
              height={512}
              className="wf-atlas-lightbox-img"
            />
            <div
              className="flex w-full max-w-[512px] items-center justify-between gap-3 rounded-lg border px-3.5 py-2"
              style={{
                backgroundColor: "var(--surface)",
                borderColor: "var(--border-strong)",
                boxShadow: "var(--shadow-overlay)",
              }}
            >
              <span
                className="wf-serif truncate text-[18px] font-bold"
                style={{ color: "var(--fg)" }}
              >
                {lightboxImage.word}
              </span>
              <button
                type="button"
                className="wf-icon-btn h-8 w-8"
                aria-label="关闭插画大图"
                onClick={() => setLightboxImage(null)}
              >
                <X size={18} strokeWidth={1.7} aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <BooksDrawer />
      <ManageBooksModal />
      <StatsModal
        themeMode={themeMode}
        setThemeMode={setThemeMode}
        autoPlay={autoPlay}
        setAutoPlay={setAutoPlay}
      />
      <ToastBar />
    </div>
  );
}
