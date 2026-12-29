import { TRPCError } from "@trpc/server";
import { PAGE_SIZE } from "~/common/constants";
import {
  EMPTY_WORD_MEMORY,
  nextStudyDayStartMs,
  scheduleFsrsReview,
  shanghaiStudyDateKey,
  shanghaiStudyDayIndex,
  studyDayIndexToDateKey,
} from "~/common/fsrs";
import type {
  DueScope,
  FsrsGrade,
  IBookCatalogItem,
  IBooksWithProgress,
  ISearchScope,
  ISearchWordsPage,
  IStudyDay,
  IStudyStats,
  IWordAtlasExample,
  IWordAtlasInfo,
  IWordBundle,
  IWordMemorySnapshot,
  IWordPosTextItem,
  IWordRow,
  IWordStaticBundle,
  IWordTextItem,
  IWordTranslation,
  IWordUndoMemoryRow,
  IWordUndoPayload,
  IWordUndoStudyLogRow,
  IWordsPage,
  ListTabType,
  MemoryStatus,
} from "~/common/types";

export type D1Queryable = Pick<D1Database, "prepare" | "batch">;

const BOOKS_CACHE_KEY = "https://wordsfunny.internal/cache/books-catalog-v1";
const BOOKS_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const WORD_CACHE_TTL_SECONDS = 7 * 24 * 60 * 60;
const WORD_LRU_LIMIT = 256;
const DAY_MS = 86_400_000;
const CJK_RE = /[\u4e00-\u9fff]/;
const GLOBAL_CONTAINS_CURSOR_BASE = 1_000_000;

const TOPIC_ZH_MAP: Record<string, string> = {
  education: "教育",
  work: "职场",
  technology: "科技",
  science: "科学",
  environment: "环境",
  health: "健康",
  society: "社会",
  government: "政府",
  economy: "经济",
  media: "媒体",
  arts: "艺术",
  travel: "旅行",
  city: "城市",
  nature: "自然",
  daily: "日常",
  emotion: "情感",
  thinking: "思维",
  sport: "运动",
  history: "历史",
};

const TOPIC_LOOKUP_MAP: Record<string, string> = Object.fromEntries(
  Object.entries(TOPIC_ZH_MAP).flatMap(([en, zh]) => [
    [en.toLowerCase(), en],
    [zh, en],
  ]),
);

const DUE_CURSOR_STRIDE = 10_000_000;
const DUE_MAX_LAPSES = 99_999;

function encodeDueCursor(lapses: number, id: number): number {
  const clamped = Math.max(0, Math.min(DUE_MAX_LAPSES, Math.floor(lapses)));
  return (clamped + 1) * DUE_CURSOR_STRIDE + id;
}

function decodeDueCursor(cursor: number): { lapses: number; id: number } | null {
  if (cursor < DUE_CURSOR_STRIDE) return null;
  return {
    lapses: Math.floor(cursor / DUE_CURSOR_STRIDE) - 1,
    id: cursor % DUE_CURSOR_STRIDE,
  };
}

let cachedBooksCatalog: IBookCatalogItem[] | null = null;
let cachedBooksCatalogAt = 0;

const wordStaticLru = new Map<string, IWordStaticBundle>();

function getDefaultCache(): Cache | null {
  if (typeof caches !== "undefined" && "default" in caches) {
    return (caches as unknown as { default: Cache }).default;
  }
  return null;
}

function lruGet(key: string): IWordStaticBundle | undefined {
  const hit = wordStaticLru.get(key);
  if (!hit) return undefined;
  wordStaticLru.delete(key);
  wordStaticLru.set(key, hit);
  return hit;
}

function lruSet(key: string, val: IWordStaticBundle): void {
  if (wordStaticLru.has(key)) {
    wordStaticLru.delete(key);
  } else if (wordStaticLru.size >= WORD_LRU_LIMIT) {
    const oldestKey = wordStaticLru.keys().next().value;
    if (oldestKey !== undefined) wordStaticLru.delete(oldestKey);
  }
  wordStaticLru.set(key, val);
}

function escapeLike(input: string): string {
  return input.replace(/[\\%_]/g, "\\$&");
}

function normalizeWordLower(word: string): string {
  return word.trim().replace(/[A-Z]/g, (c) => c.toLowerCase());
}

function normalizeMemoryStatus(raw: unknown): MemoryStatus {
  if (raw === "review" || raw === "mastered") return raw;
  return "new";
}

function normalizeMemorySnapshot(
  raw: Record<string, unknown> | null | undefined,
): IWordMemorySnapshot {
  if (!raw) return EMPTY_WORD_MEMORY;
  return {
    status: normalizeMemoryStatus(raw.status),
    dueAt: raw.dueAt != null ? Number(raw.dueAt) : null,
    stability: Number(raw.stability ?? 0),
    difficulty: Number(raw.difficulty ?? 5),
    reps: Number(raw.reps ?? 0),
    lapses: Number(raw.lapses ?? 0),
    fsrsState: Number(raw.fsrsState ?? 0),
    lastReviewAt: raw.lastReviewAt != null ? Number(raw.lastReviewAt) : null,
  };
}

function extractPrevMemoryRow(
  row: Record<string, unknown>,
): IWordUndoMemoryRow | null {
  if (
    row.memWordLower == null ||
    (row.status !== "review" && row.status !== "mastered")
  ) {
    return null;
  }
  return {
    status: row.status,
    dueAt: Number(row.dueAt ?? 0),
    stability: Number(row.stability ?? 0),
    difficulty: Number(row.difficulty ?? 5),
    elapsedDays: Number(row.elapsedDays ?? 0),
    scheduledDays: Number(row.scheduledDays ?? 0),
    reps: Number(row.reps ?? 0),
    lapses: Number(row.lapses ?? 0),
    fsrsState: Number(row.fsrsState ?? 0),
    lastReviewAt: row.lastReviewAt != null ? Number(row.lastReviewAt) : null,
    createdAt: Number(row.createdAt ?? 0),
    updatedAt: Number(row.updatedAt ?? 0),
  };
}

function extractPrevStudyLogRow(
  row: Record<string, unknown>,
): IWordUndoStudyLogRow | null {
  if (row.logStudyDate == null) return null;
  return {
    actionCount: Number(row.logActionCount ?? 1),
    reviewCount: Number(row.logReviewCount ?? 0),
    isNew: Number(row.logIsNew ?? 0),
    firstAt: Number(row.logFirstAt ?? 0),
    lastAt: Number(row.logLastAt ?? 0),
  };
}

function normalizeWordAtlas(
  raw: Record<string, unknown> | null | undefined,
): IWordAtlasInfo | null {
  if (!raw) return null;
  const atlasId = String(raw.atlasId ?? "").trim();
  if (!atlasId) return null;
  const topic = String(raw.topic ?? "").trim();
  const topicZh = TOPIC_ZH_MAP[topic.toLowerCase()] ?? topic;
  const ex1En = String(raw.ex1En ?? "").trim();
  const ex1Zh = String(raw.ex1Zh ?? "").trim();
  const ex2En = String(raw.ex2En ?? "").trim();
  const ex2Zh = String(raw.ex2Zh ?? "").trim();

  const examples: IWordAtlasExample[] = [];
  if (ex1En) {
    examples.push({
      en: ex1En,
      zh: ex1Zh,
      kind: "daily",
      audioUrl:
        Number(raw.ex1Pack ?? -1) >= 0 ? `/atlas/audio/ex/${atlasId}.mp3` : null,
    });
  }
  if (ex2En) {
    examples.push({
      en: ex2En,
      zh: ex2Zh,
      kind: "ielts",
      audioUrl:
        Number(raw.ex2Pack ?? -1) >= 0
          ? `/atlas/audio/ex2/${atlasId}.mp3`
          : null,
    });
  }

  return {
    atlasId,
    cefr: String(raw.cefr ?? "").trim(),
    topic,
    topicZh,
    tip: String(raw.tip ?? "").trim(),
    illustrationUrl:
      Number(raw.imgPack ?? -1) >= 0 ? `/atlas/img/${atlasId}.webp` : null,
    ukAudioUrl: `/atlas/audio/uk/${atlasId}.mp3`,
    usAudioUrl: `/atlas/audio/us/${atlasId}.mp3`,
    examples,
  };
}

function normalizeWordRow(raw: Record<string, unknown>): IWordRow {
  const memoryStatus = normalizeMemoryStatus(raw.memoryStatus);
  return {
    id: Number(raw.id),
    bookSlug: String(raw.bookSlug ?? ""),
    bookName: raw.bookName != null ? String(raw.bookName) : undefined,
    slug: String(raw.slug ?? ""),
    word: String(raw.word ?? ""),
    usPronounce: String(raw.usPronounce ?? ""),
    ukPronounce: String(raw.ukPronounce ?? ""),
    remember: String(raw.remember ?? ""),
    isDone: memoryStatus === "mastered",
    memoryStatus,
    dueAt: raw.dueAt != null ? Number(raw.dueAt) : null,
    lapses: Number(raw.lapses ?? 0),
    transPreview: String(raw.transPreview ?? ""),
  };
}

export async function getBooksCatalog(
  db: D1Queryable,
  ctx?: ExecutionContext,
): Promise<IBookCatalogItem[]> {
  const now = Date.now();
  if (cachedBooksCatalog && now - cachedBooksCatalogAt < BOOKS_CACHE_TTL_MS) {
    return cachedBooksCatalog;
  }

  const edgeCache = getDefaultCache();
  if (edgeCache) {
    try {
      const hit = await edgeCache.match(BOOKS_CACHE_KEY);
      if (hit) {
        const data = (await hit.json()) as IBookCatalogItem[];
        if (Array.isArray(data) && data.length > 0) {
          cachedBooksCatalog = data;
          cachedBooksCatalogAt = now;
          return data;
        }
      }
    } catch {
      // Cache read miss; fall through to D1
    }
  }

  const res = await db
    .prepare(
      `SELECT b.id, b.slug, b.cover, b.name, COUNT(w.id) AS wordsCount
       FROM "Book" b
       LEFT JOIN "Word" w ON w.bookSlug = b.slug
       GROUP BY b.id
       ORDER BY b.id ASC`,
    )
    .all<Record<string, unknown>>();

  const catalog: IBookCatalogItem[] = (res.results ?? []).map((r) => ({
    id: Number(r.id),
    slug: String(r.slug ?? ""),
    cover: String(r.cover ?? ""),
    name: String(r.name ?? ""),
    wordsCount: Number(r.wordsCount ?? 0),
  }));

  if (catalog.length > 0) {
    cachedBooksCatalog = catalog;
    cachedBooksCatalogAt = now;
    if (edgeCache) {
      const response = new Response(JSON.stringify(catalog), {
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "public, max-age=86400",
        },
      });
      if (ctx) {
        ctx.waitUntil(edgeCache.put(BOOKS_CACHE_KEY, response));
      } else {
        void edgeCache.put(BOOKS_CACHE_KEY, response).catch(() => {});
      }
    }
  }

  return catalog;
}

export async function getBooksWithProgress(
  db: D1Queryable,
  ctx?: ExecutionContext,
): Promise<IBooksWithProgress> {
  const nowMs = Date.now();
  const [catalog, batchRes] = await Promise.all([
    getBooksCatalog(db, ctx),
    db.batch([
      db.prepare(`SELECT bookSlug FROM "StarBook" ORDER BY updatedAt DESC`),
      // CROSS JOIN forces SQLite to scan WordMemory first and probe Word_word_idx
      db
        .prepare(
          `SELECT w.bookSlug AS bookSlug,
                  SUM(CASE WHEN wm.status = 'mastered' THEN 1 ELSE 0 END) AS doneCount,
                  SUM(CASE WHEN wm.status = 'review' AND wm.dueAt <= ?1 THEN 1 ELSE 0 END) AS dueCount,
                  SUM(CASE WHEN wm.status = 'review' THEN 1 ELSE 0 END) AS reviewCount
           FROM "WordMemory" wm
           CROSS JOIN "Word" w ON w.word = wm.wordLower COLLATE NOCASE
           GROUP BY w.bookSlug`,
        )
        .bind(nowMs),
      db
        .prepare(
          `SELECT status,
                  COUNT(*) AS cnt,
                  SUM(CASE WHEN status = 'review' AND dueAt <= ?1 THEN 1 ELSE 0 END) AS dueCnt
           FROM "WordMemory"
           GROUP BY status`,
        )
        .bind(nowMs),
      db
        .prepare(`SELECT COUNT(*) AS cnt FROM "StudyLog" WHERE studyDate = ?1`)
        .bind(shanghaiStudyDateKey(nowMs)),
    ]),
  ]);

  const starRows = (batchRes[0].results ?? []) as Array<{ bookSlug: string }>;
  const starBooks = starRows.map((r) => String(r.bookSlug));

  const countRows = (batchRes[1].results ?? []) as Array<{
    bookSlug: string;
    doneCount: number;
    dueCount: number;
    reviewCount: number;
  }>;
  const countsMap = new Map<
    string,
    { doneCount: number; dueCount: number; reviewCount: number }
  >();
  for (const r of countRows) {
    countsMap.set(String(r.bookSlug), {
      doneCount: Number(r.doneCount ?? 0),
      dueCount: Number(r.dueCount ?? 0),
      reviewCount: Number(r.reviewCount ?? 0),
    });
  }

  let totalDone = 0;
  let totalDue = 0;
  let totalReview = 0;
  const totalRows = (batchRes[2].results ?? []) as Array<{
    status: string;
    cnt: number;
    dueCnt: number;
  }>;
  for (const r of totalRows) {
    if (r.status === "mastered") {
      totalDone = Number(r.cnt ?? 0);
    } else if (r.status === "review") {
      totalReview = Number(r.cnt ?? 0);
      totalDue = Number(r.dueCnt ?? 0);
    }
  }

  const todayDone = Number(
    ((batchRes[3].results?.[0] ?? undefined) as { cnt?: number } | undefined)
      ?.cnt ?? 0,
  );

  return {
    allBooks: catalog.map((b) => {
      const counts = countsMap.get(b.slug);
      return {
        ...b,
        doneCount: counts?.doneCount ?? 0,
        dueCount: counts?.dueCount ?? 0,
        reviewCount: counts?.reviewCount ?? 0,
      };
    }),
    starBooks,
    totalDone,
    totalDue,
    totalReview,
    todayDone,
  };
}

export async function getFirstStarredBookSlug(
  db: D1Queryable,
): Promise<string | null> {
  const row = await db
    .prepare(`SELECT bookSlug FROM "StarBook" ORDER BY updatedAt DESC LIMIT 1`)
    .first<{ bookSlug: string }>();
  return row ? String(row.bookSlug) : null;
}

const TRANS_PREVIEW_SQL = `(
  SELECT GROUP_CONCAT(
    CASE WHEN t.pos != '' THEN t.pos || '. ' || t.transCn ELSE t.transCn END,
    ' · '
  )
  FROM "Translation" t
  WHERE t.wordSlug = w.slug
) AS transPreview`;

export async function getWordsPage(
  db: D1Queryable,
  params: {
    bookSlug: string;
    tab: ListTabType;
    dueScope?: DueScope;
    afterId?: number;
    dueBeforeMs?: number;
  },
): Promise<IWordsPage> {
  const afterId = Math.max(0, Math.floor(params.afterId ?? 0));
  const limit = PAGE_SIZE + 1;
  const dueScope = params.dueScope ?? "book";
  const nowMs = params.dueBeforeMs ?? Date.now();

  let res: D1Result<Record<string, unknown>>;
  if (params.tab === "DUE" && dueScope === "all") {
    const decoded = decodeDueCursor(afterId);
    res =
      decoded === null
        ? await db
            .prepare(
              `WITH due_rep AS (
                 SELECT wm.wordLower,
                        wm.status AS memoryStatus,
                        wm.dueAt AS dueAt,
                        MAX(COALESCE(wm.lapses, 0)) AS lapses,
                        COALESCE(MIN(CASE WHEN w.bookSlug = ?2 THEN w.id END), MIN(w.id)) AS repId
                 FROM "WordMemory" wm
                 INNER JOIN "Word" w ON w.word = wm.wordLower COLLATE NOCASE
                 WHERE wm.status = 'review' AND wm.dueAt <= ?1
                 GROUP BY wm.wordLower
               )
               SELECT w.id, w.bookSlug, b.name AS bookName, w.slug, w.word, w.usPronounce, w.ukPronounce, w.remember,
                      d.memoryStatus, d.dueAt, d.lapses, ${TRANS_PREVIEW_SQL}
               FROM due_rep d
               INNER JOIN "Word" w ON w.id = d.repId
               INNER JOIN "Book" b ON b.slug = w.bookSlug
               ORDER BY d.lapses DESC, d.repId ASC
               LIMIT ?3`,
            )
            .bind(nowMs, params.bookSlug, limit)
            .all<Record<string, unknown>>()
        : await db
            .prepare(
              `WITH due_rep AS (
                 SELECT wm.wordLower,
                        wm.status AS memoryStatus,
                        wm.dueAt AS dueAt,
                        MAX(COALESCE(wm.lapses, 0)) AS lapses,
                        COALESCE(MIN(CASE WHEN w.bookSlug = ?2 THEN w.id END), MIN(w.id)) AS repId
                 FROM "WordMemory" wm
                 INNER JOIN "Word" w ON w.word = wm.wordLower COLLATE NOCASE
                 WHERE wm.status = 'review' AND wm.dueAt <= ?1
                 GROUP BY wm.wordLower
               )
               SELECT w.id, w.bookSlug, b.name AS bookName, w.slug, w.word, w.usPronounce, w.ukPronounce, w.remember,
                      d.memoryStatus, d.dueAt, d.lapses, ${TRANS_PREVIEW_SQL}
               FROM due_rep d
               INNER JOIN "Word" w ON w.id = d.repId
               INNER JOIN "Book" b ON b.slug = w.bookSlug
               WHERE (d.lapses < ?3 OR (d.lapses = ?3 AND d.repId > ?4))
               ORDER BY d.lapses DESC, d.repId ASC
               LIMIT ?5`,
            )
            .bind(nowMs, params.bookSlug, decoded.lapses, decoded.id, limit)
            .all<Record<string, unknown>>();
  } else if (params.tab === "DUE") {
    const decoded = decodeDueCursor(afterId);
    res =
      decoded === null
        ? await db
            .prepare(
              `SELECT w.id, w.bookSlug, w.slug, w.word, w.usPronounce, w.ukPronounce, w.remember,
                      wm.status AS memoryStatus, wm.dueAt AS dueAt, COALESCE(wm.lapses, 0) AS lapses, ${TRANS_PREVIEW_SQL}
               FROM "Word" w
               INNER JOIN "WordMemory" wm ON wm.wordLower = w.word COLLATE NOCASE
               WHERE w.bookSlug = ?1 AND wm.status = 'review' AND wm.dueAt <= ?2
               ORDER BY COALESCE(wm.lapses, 0) DESC, w.id ASC
               LIMIT ?3`,
            )
            .bind(params.bookSlug, nowMs, limit)
            .all<Record<string, unknown>>()
        : await db
            .prepare(
              `SELECT w.id, w.bookSlug, w.slug, w.word, w.usPronounce, w.ukPronounce, w.remember,
                      wm.status AS memoryStatus, wm.dueAt AS dueAt, COALESCE(wm.lapses, 0) AS lapses, ${TRANS_PREVIEW_SQL}
               FROM "Word" w
               INNER JOIN "WordMemory" wm ON wm.wordLower = w.word COLLATE NOCASE
               WHERE w.bookSlug = ?1 AND wm.status = 'review' AND wm.dueAt <= ?2
                 AND (COALESCE(wm.lapses, 0) < ?3 OR (COALESCE(wm.lapses, 0) = ?3 AND w.id > ?4))
               ORDER BY COALESCE(wm.lapses, 0) DESC, w.id ASC
               LIMIT ?5`,
            )
            .bind(params.bookSlug, nowMs, decoded.lapses, decoded.id, limit)
            .all<Record<string, unknown>>();
  } else if (params.tab === "DONE") {
    res = await db
      .prepare(
        `SELECT w.id, w.bookSlug, w.slug, w.word, w.usPronounce, w.ukPronounce, w.remember,
                wm.status AS memoryStatus, wm.dueAt AS dueAt, COALESCE(wm.lapses, 0) AS lapses, ${TRANS_PREVIEW_SQL}
         FROM "Word" w
         INNER JOIN "WordMemory" wm ON wm.wordLower = w.word COLLATE NOCASE
         WHERE w.bookSlug = ?1 AND wm.status = 'mastered' AND w.id > ?2
         ORDER BY w.id ASC
         LIMIT ?3`,
      )
      .bind(params.bookSlug, afterId, limit)
      .all<Record<string, unknown>>();
  } else if (params.tab === "UNDONE") {
    res = await db
      .prepare(
        `SELECT w.id, w.bookSlug, w.slug, w.word, w.usPronounce, w.ukPronounce, w.remember,
                'new' AS memoryStatus, NULL AS dueAt, 0 AS lapses, ${TRANS_PREVIEW_SQL}
         FROM "Word" w
         LEFT JOIN "WordMemory" wm ON wm.wordLower = w.word COLLATE NOCASE
         WHERE w.bookSlug = ?1 AND wm.wordLower IS NULL AND w.id > ?2
         ORDER BY w.id ASC
         LIMIT ?3`,
      )
      .bind(params.bookSlug, afterId, limit)
      .all<Record<string, unknown>>();
  } else {
    res = await db
      .prepare(
        `SELECT w.id, w.bookSlug, w.slug, w.word, w.usPronounce, w.ukPronounce, w.remember,
                COALESCE(wm.status, 'new') AS memoryStatus, wm.dueAt AS dueAt, COALESCE(wm.lapses, 0) AS lapses, ${TRANS_PREVIEW_SQL}
         FROM "Word" w
         LEFT JOIN "WordMemory" wm ON wm.wordLower = w.word COLLATE NOCASE
         WHERE w.bookSlug = ?1 AND w.id > ?2
         ORDER BY w.id ASC
         LIMIT ?3`,
      )
      .bind(params.bookSlug, afterId, limit)
      .all<Record<string, unknown>>();
  }

  const rows = (res.results ?? []).map(normalizeWordRow);
  const hasMore = rows.length > PAGE_SIZE;
  const items = hasMore ? rows.slice(0, PAGE_SIZE) : rows;
  const lastItem = items[items.length - 1];
  const nextCursor =
    hasMore && lastItem
      ? params.tab === "DUE"
        ? encodeDueCursor(lastItem.lapses ?? 0, lastItem.id)
        : lastItem.id
      : null;

  return { items, nextCursor };
}

function buildWordCacheKey(wordSlug: string): string {
  return `https://wordsfunny.internal/cache/word-bundle-v3/${encodeURIComponent(wordSlug)}`;
}

export async function getWordBundle(
  db: D1Queryable,
  wordSlug: string,
  ctx?: ExecutionContext,
): Promise<IWordBundle | null> {
  const slug = wordSlug.trim();
  if (!slug) return null;

  let staticBundle = lruGet(slug);
  if (!staticBundle) {
    const edgeCache = getDefaultCache();
    if (edgeCache) {
      try {
        const hit = await edgeCache.match(buildWordCacheKey(slug));
        if (hit) {
          const parsed = (await hit.json()) as IWordStaticBundle;
          if (parsed && parsed.word?.slug) {
            staticBundle = parsed;
            lruSet(slug, parsed);
          }
        }
      } catch {
        // Ignore cache read error and fall back to D1
      }
    }
  }

  if (staticBundle) {
    const memoryRow = await db
      .prepare(
        `SELECT status, dueAt, stability, difficulty, reps, lapses, fsrsState, lastReviewAt
         FROM "WordMemory"
         WHERE wordLower = ?1 COLLATE NOCASE
         LIMIT 1`,
      )
      .bind(normalizeWordLower(staticBundle.word.word))
      .first<Record<string, unknown>>();
    const memory = normalizeMemorySnapshot(memoryRow);
    return { ...staticBundle, isDone: memory.status === "mastered", memory };
  }

  const batch = await db.batch([
    db
      .prepare(
        `SELECT w.id, w.bookSlug, b.name AS bookName, w.slug, w.word,
                w.usPronounce, w.ukPronounce, w.remember
         FROM "Word" w
         INNER JOIN "Book" b ON b.slug = w.bookSlug
         WHERE w.slug = ?1
         LIMIT 1`,
      )
      .bind(slug),
    db
      .prepare(
        `SELECT id, pos, transCn, transEn
         FROM "Translation" WHERE wordSlug = ?1 ORDER BY id ASC`,
      )
      .bind(slug),
    db
      .prepare(
        `SELECT id, content, transCn
         FROM "Phrase" WHERE wordSlug = ?1 ORDER BY id ASC`,
      )
      .bind(slug),
    db
      .prepare(
        `SELECT id, content, transCn
         FROM "Sentence" WHERE wordSlug = ?1 ORDER BY id ASC`,
      )
      .bind(slug),
    db
      .prepare(
        `SELECT id, pos, content, transCn
         FROM "Synonym" WHERE wordSlug = ?1 ORDER BY id ASC`,
      )
      .bind(slug),
    db
      .prepare(
        `SELECT id, pos, content, transCn
         FROM "Cognate" WHERE wordSlug = ?1 ORDER BY id ASC`,
      )
      .bind(slug),
    db
      .prepare(
        `SELECT wa.atlasId, wa.cefr, wa.topic, wa.tip,
                wa.ex1En, wa.ex1Zh, wa.ex2En, wa.ex2Zh,
                wa.imgPack, wa.ex1Pack, wa.ex2Pack
         FROM "Word" w
         INNER JOIN "WordAtlas" wa ON wa.wordLower = LOWER(TRIM(w.word))
         WHERE w.slug = ?1
         LIMIT 1`,
      )
      .bind(slug),
    db
      .prepare(
        `SELECT wm.status, wm.dueAt, wm.stability, wm.difficulty,
                wm.reps, wm.lapses, wm.fsrsState, wm.lastReviewAt
         FROM "Word" w
         INNER JOIN "WordMemory" wm ON wm.wordLower = LOWER(TRIM(w.word))
         WHERE w.slug = ?1
         LIMIT 1`,
      )
      .bind(slug),
  ]);

  const wordRaw = (batch[0].results?.[0] ?? null) as Record<
    string,
    unknown
  > | null;
  if (!wordRaw) return null;

  const built: IWordStaticBundle = {
    word: {
      id: Number(wordRaw.id),
      bookSlug: String(wordRaw.bookSlug ?? ""),
      bookName: String(wordRaw.bookName ?? ""),
      slug: String(wordRaw.slug ?? ""),
      word: String(wordRaw.word ?? ""),
      usPronounce: String(wordRaw.usPronounce ?? ""),
      ukPronounce: String(wordRaw.ukPronounce ?? ""),
      remember: String(wordRaw.remember ?? ""),
    },
    translations: ((batch[1].results ?? []) as Array<Record<string, unknown>>).map(
      (r): IWordTranslation => ({
        id: Number(r.id),
        pos: String(r.pos ?? ""),
        transCn: String(r.transCn ?? ""),
        transEn: String(r.transEn ?? ""),
      }),
    ),
    phrases: ((batch[2].results ?? []) as Array<Record<string, unknown>>).map(
      (r): IWordTextItem => ({
        id: Number(r.id),
        content: String(r.content ?? ""),
        transCn: String(r.transCn ?? ""),
      }),
    ),
    sentences: ((batch[3].results ?? []) as Array<Record<string, unknown>>).map(
      (r): IWordTextItem => ({
        id: Number(r.id),
        content: String(r.content ?? ""),
        transCn: String(r.transCn ?? ""),
      }),
    ),
    synonyms: ((batch[4].results ?? []) as Array<Record<string, unknown>>).map(
      (r): IWordPosTextItem => ({
        id: Number(r.id),
        pos: String(r.pos ?? ""),
        content: String(r.content ?? ""),
        transCn: String(r.transCn ?? ""),
      }),
    ),
    cognates: ((batch[5].results ?? []) as Array<Record<string, unknown>>).map(
      (r): IWordPosTextItem => ({
        id: Number(r.id),
        pos: String(r.pos ?? ""),
        content: String(r.content ?? ""),
        transCn: String(r.transCn ?? ""),
      }),
    ),
    atlas: normalizeWordAtlas(
      (batch[6].results?.[0] ?? null) as Record<string, unknown> | null,
    ),
  };

  lruSet(slug, built);
  const edgeCache = getDefaultCache();
  if (edgeCache) {
    const response = new Response(JSON.stringify(built), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": `public, max-age=${WORD_CACHE_TTL_SECONDS}`,
      },
    });
    if (ctx) {
      ctx.waitUntil(edgeCache.put(buildWordCacheKey(slug), response));
    } else {
      void edgeCache.put(buildWordCacheKey(slug), response).catch(() => {});
    }
  }

  const memory = normalizeMemorySnapshot(
    (batch[7].results?.[0] ?? null) as Record<string, unknown> | null,
  );
  return { ...built, isDone: memory.status === "mastered", memory };
}

export async function searchWords(
  db: D1Queryable,
  params: {
    keyword: string;
    bookSlug?: string;
    scope: ISearchScope;
    cursor?: number;
  },
): Promise<ISearchWordsPage> {
  const raw = params.keyword.trim().slice(0, 40);
  if (!raw) return { items: [], nextCursor: null, mode: "empty" };

  const cursor = Math.max(0, Math.floor(params.cursor ?? 0));
  const offset = cursor * PAGE_SIZE;
  const limit = PAGE_SIZE + 1;
  const bookSlug = (params.bookSlug ?? "").trim();

  const runAtlasFilter = async (
    mode: "cefr" | "topic",
    wherePredicate: string,
    filterValue: string,
  ): Promise<ISearchWordsPage> => {
    const isBookScoped = params.scope === "book" && Boolean(bookSlug);
    const res = isBookScoped
      ? await db
          .prepare(
            `SELECT w.id, w.bookSlug, b.name AS bookName, w.slug, w.word, w.usPronounce, w.ukPronounce, w.remember,
                    COALESCE(wm.status, 'new') AS memoryStatus, wm.dueAt AS dueAt, COALESCE(wm.lapses, 0) AS lapses,
                    ${TRANS_PREVIEW_SQL}
             FROM "Word" w
             INNER JOIN "Book" b ON b.slug = w.bookSlug
             INNER JOIN "WordAtlas" wa ON wa.wordLower = w.word COLLATE NOCASE
             LEFT JOIN "WordMemory" wm ON wm.wordLower = w.word COLLATE NOCASE
             WHERE w.bookSlug = ?1 AND ${wherePredicate} = ?2
             ORDER BY w.id ASC
             LIMIT ?3 OFFSET ?4`,
          )
          .bind(bookSlug, filterValue, limit, offset)
          .all<Record<string, unknown>>()
      : await db
          .prepare(
            `WITH atlas_rep AS (
               SELECT wa.wordLower,
                      COALESCE(MIN(CASE WHEN w.bookSlug = ?2 THEN w.id END), MIN(w.id)) AS repId
               FROM "WordAtlas" wa
               INNER JOIN "Word" w ON w.word = wa.wordLower COLLATE NOCASE
               WHERE ${wherePredicate} = ?1
               GROUP BY wa.wordLower
             )
             SELECT w.id, w.bookSlug, b.name AS bookName, w.slug, w.word, w.usPronounce, w.ukPronounce, w.remember,
                    COALESCE(wm.status, 'new') AS memoryStatus, wm.dueAt AS dueAt, COALESCE(wm.lapses, 0) AS lapses,
                    ${TRANS_PREVIEW_SQL}
             FROM atlas_rep ar
             INNER JOIN "Word" w ON w.id = ar.repId
             INNER JOIN "Book" b ON b.slug = w.bookSlug
             LEFT JOIN "WordMemory" wm ON wm.wordLower = ar.wordLower COLLATE NOCASE
             ORDER BY (w.bookSlug = ?2) DESC, w.word COLLATE NOCASE ASC, w.id ASC
             LIMIT ?3 OFFSET ?4`,
          )
          .bind(filterValue, bookSlug, limit, offset)
          .all<Record<string, unknown>>();

    const rows = (res.results ?? []).map(normalizeWordRow);
    const hasMore = rows.length > PAGE_SIZE;
    return {
      items: hasMore ? rows.slice(0, PAGE_SIZE) : rows,
      nextCursor: hasMore ? cursor + 1 : null,
      mode,
    };
  };

  // Match CEFR before Topic so `#C1` resolves to CEFR level instead of topic lookup
  const cefrMatch = /^(?:#|cefr[:：\s]+)(A1|A2|B1|B2|C1|C2)$/i.exec(raw);
  if (cefrMatch) {
    return runAtlasFilter(
      "cefr",
      "UPPER(wa.cefr)",
      cefrMatch[1].toUpperCase(),
    );
  }

  const topicMatch = /^(?:#|主题[:：\s]*|topic[:：\s]*)(.+)$/i.exec(raw);
  if (topicMatch) {
    const resolvedTopic = TOPIC_LOOKUP_MAP[topicMatch[1].trim().toLowerCase()];
    if (resolvedTopic) {
      return runAtlasFilter("topic", "LOWER(wa.topic)", resolvedTopic);
    }
  }

  const escaped = escapeLike(raw);
  const lower = raw.toLowerCase();
  const escapedLower = escapeLike(lower);

  if (CJK_RE.test(raw)) {
    const containsPattern = `%${escaped}%`;
    const isBookScoped = params.scope === "book" && Boolean(bookSlug);
    const sql = isBookScoped
      ? `SELECT w.id, w.bookSlug, b.name AS bookName, w.slug, w.word, w.usPronounce, w.ukPronounce, w.remember,
                COALESCE(wm.status, 'new') AS memoryStatus, wm.dueAt AS dueAt, COALESCE(wm.lapses, 0) AS lapses,
                ${TRANS_PREVIEW_SQL}
         FROM "Word" w
         INNER JOIN "Book" b ON b.slug = w.bookSlug
         INNER JOIN "Translation" t ON t.wordSlug = w.slug
         LEFT JOIN "WordMemory" wm ON wm.wordLower = w.word COLLATE NOCASE
         WHERE w.bookSlug = ?1 AND t.transCn LIKE ?2 ESCAPE '\\'
         GROUP BY w.id
         ORDER BY w.word COLLATE NOCASE ASC, w.id ASC
         LIMIT ?3 OFFSET ?4`
      : `SELECT w.id, w.bookSlug, b.name AS bookName, w.slug, w.word, w.usPronounce, w.ukPronounce, w.remember,
                COALESCE(wm.status, 'new') AS memoryStatus, wm.dueAt AS dueAt, COALESCE(wm.lapses, 0) AS lapses,
                ${TRANS_PREVIEW_SQL}
         FROM "Translation" t
         INNER JOIN "Word" w ON w.slug = t.wordSlug
         INNER JOIN "Book" b ON b.slug = w.bookSlug
         LEFT JOIN "WordMemory" wm ON wm.wordLower = w.word COLLATE NOCASE
         WHERE t.transCn LIKE ?1 ESCAPE '\\'
         GROUP BY w.id
         ORDER BY (w.bookSlug = ?2) DESC, w.word COLLATE NOCASE ASC, w.id ASC
         LIMIT ?3 OFFSET ?4`;

    const res = isBookScoped
      ? await db
          .prepare(sql)
          .bind(bookSlug, containsPattern, limit, offset)
          .all<Record<string, unknown>>()
      : await db
          .prepare(sql)
          .bind(containsPattern, bookSlug, limit, offset)
          .all<Record<string, unknown>>();

    const rows = (res.results ?? []).map(normalizeWordRow);
    const hasMore = rows.length > PAGE_SIZE;
    return {
      items: hasMore ? rows.slice(0, PAGE_SIZE) : rows,
      nextCursor: hasMore ? cursor + 1 : null,
      mode: "zh",
    };
  }

  // English search
  if (params.scope === "book" && bookSlug) {
    const containsPattern = `%${escapedLower}%`;
    const prefixPattern = `${escapedLower}%`;
    const res = await db
      .prepare(
        `SELECT w.id, w.bookSlug, b.name AS bookName, w.slug, w.word, w.usPronounce, w.ukPronounce, w.remember,
                COALESCE(wm.status, 'new') AS memoryStatus, wm.dueAt AS dueAt, COALESCE(wm.lapses, 0) AS lapses,
                ${TRANS_PREVIEW_SQL}
         FROM "Word" w
         INNER JOIN "Book" b ON b.slug = w.bookSlug
         LEFT JOIN "WordMemory" wm ON wm.wordLower = w.word COLLATE NOCASE
         WHERE w.bookSlug = ?1 AND w.word LIKE ?2 ESCAPE '\\'
         ORDER BY (LOWER(w.word) = ?3) DESC,
                  (LOWER(w.word) LIKE ?4 ESCAPE '\\') DESC,
                  w.word COLLATE NOCASE ASC,
                  w.id ASC
         LIMIT ?5 OFFSET ?6`,
      )
      .bind(bookSlug, containsPattern, lower, prefixPattern, limit, offset)
      .all<Record<string, unknown>>();

    const rows = (res.results ?? []).map(normalizeWordRow);
    const hasMore = rows.length > PAGE_SIZE;
    return {
      items: hasMore ? rows.slice(0, PAGE_SIZE) : rows,
      nextCursor: hasMore ? cursor + 1 : null,
      mode: "contains",
    };
  }

  // Global English search: prefix first, full paginated contains fallback when sparse
  const containsPattern = `%${escapedLower}%`;
  const prefixPattern = `${escapedLower}%`;
  const runGlobalContains = async (
    containsOffset: number,
    baseCursor: number,
  ): Promise<ISearchWordsPage> => {
    const containsRes = await db
      .prepare(
        `SELECT w.id, w.bookSlug, b.name AS bookName, w.slug, w.word, w.usPronounce, w.ukPronounce, w.remember,
                COALESCE(wm.status, 'new') AS memoryStatus, wm.dueAt AS dueAt, COALESCE(wm.lapses, 0) AS lapses,
                ${TRANS_PREVIEW_SQL}
         FROM "Word" w
         INNER JOIN "Book" b ON b.slug = w.bookSlug
         LEFT JOIN "WordMemory" wm ON wm.wordLower = w.word COLLATE NOCASE
         WHERE w.word LIKE ?1 ESCAPE '\\'
         ORDER BY (LOWER(w.word) = ?2) DESC,
                  (w.word LIKE ?3 ESCAPE '\\') DESC,
                  (w.bookSlug = ?4) DESC,
                  w.word COLLATE NOCASE ASC,
                  w.id ASC
         LIMIT ?5 OFFSET ?6`,
      )
      .bind(
        containsPattern,
        lower,
        prefixPattern,
        bookSlug,
        limit,
        containsOffset,
      )
      .all<Record<string, unknown>>();

    const rows = (containsRes.results ?? []).map(normalizeWordRow);
    const hasMore = rows.length > PAGE_SIZE;
    return {
      items: hasMore ? rows.slice(0, PAGE_SIZE) : rows,
      nextCursor: hasMore ? baseCursor + 1 : null,
      mode: "contains",
    };
  };

  if (cursor >= GLOBAL_CONTAINS_CURSOR_BASE) {
    return runGlobalContains(
      (cursor - GLOBAL_CONTAINS_CURSOR_BASE) * PAGE_SIZE,
      cursor,
    );
  }

  // Global English search phase 1: index-friendly prefix scan on Word_word_idx (COLLATE NOCASE)
  const prefixRes = await db
    .prepare(
      `SELECT w.id, w.bookSlug, b.name AS bookName, w.slug, w.word, w.usPronounce, w.ukPronounce, w.remember,
              COALESCE(wm.status, 'new') AS memoryStatus, wm.dueAt AS dueAt, COALESCE(wm.lapses, 0) AS lapses,
              ${TRANS_PREVIEW_SQL}
       FROM "Word" w
       INNER JOIN "Book" b ON b.slug = w.bookSlug
       LEFT JOIN "WordMemory" wm ON wm.wordLower = w.word COLLATE NOCASE
       WHERE w.word LIKE ?1 ESCAPE '\\'
       ORDER BY (LOWER(w.word) = ?2) DESC,
                (w.bookSlug = ?3) DESC,
                w.word COLLATE NOCASE ASC,
                w.id ASC
       LIMIT ?4 OFFSET ?5`,
    )
    .bind(prefixPattern, lower, bookSlug, limit, offset)
    .all<Record<string, unknown>>();

  const prefixRows = (prefixRes.results ?? []).map(normalizeWordRow);
  const prefixHasMore = prefixRows.length > PAGE_SIZE;
  const items = prefixHasMore ? prefixRows.slice(0, PAGE_SIZE) : prefixRows;

  // Phase 2 fallback: only on first page when prefix matches are sparse and keyword >= 3 chars
  if (cursor === 0 && items.length < 15 && lower.length >= 3) {
    return runGlobalContains(0, GLOBAL_CONTAINS_CURSOR_BASE);
  }

  return {
    items,
    nextCursor: prefixHasMore ? cursor + 1 : null,
    mode: "prefix",
  };
}

const STUDY_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MIN_VALID_STUDY_DATE = "2020-01-01";

function studyDateKeyToDayIndex(dateKey: string): number | null {
  const match = STUDY_DATE_RE.exec(dateKey);
  if (!match) return null;
  return Math.floor(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / DAY_MS,
  );
}

function pickEarliestStudyDate(
  current: string | null,
  date: string,
  todayKey: string,
): string | null {
  if (
    STUDY_DATE_RE.test(date) &&
    date >= MIN_VALID_STUDY_DATE &&
    date <= todayKey &&
    (current === null || date < current)
  ) {
    return date;
  }
  return current;
}

export async function getStudyStats(db: D1Queryable): Promise<IStudyStats> {
  const nowMs = Date.now();
  const todayIdx = shanghaiStudyDayIndex(nowMs);
  const todayKey = studyDayIndexToDateKey(todayIdx);

  const batch = await db.batch([
    db
      .prepare(
        `SELECT
           SUM(CASE WHEN status = 'mastered' THEN 1 ELSE 0 END) AS totalDone,
           SUM(CASE WHEN status = 'review' AND dueAt <= ?1 THEN 1 ELSE 0 END) AS dueNow,
           SUM(CASE WHEN status = 'review' THEN 1 ELSE 0 END) AS activeReview
         FROM "WordMemory"`,
      )
      .bind(nowMs),
    db.prepare(
      `SELECT studyDate AS date,
              COUNT(*) AS count,
              SUM(CASE WHEN isNew = 1 THEN 1 ELSE 0 END) AS newCount,
              SUM(reviewCount) AS reviewActions
       FROM "StudyLog"
       GROUP BY studyDate
       ORDER BY studyDate ASC`,
    ),
    db.prepare(
      `SELECT studyDate AS date, durationSec
       FROM "StudyDaily"
       ORDER BY studyDate ASC`,
    ),
  ]);

  const totals = (batch[0].results?.[0] ?? undefined) as
    | { totalDone?: number; dueNow?: number; activeReview?: number }
    | undefined;
  const totalDone = Number(totals?.totalDone ?? 0);
  const dueNow = Number(totals?.dueNow ?? 0);
  const activeReview = Number(totals?.activeReview ?? 0);

  // Derive firstStudyDate dynamically from D1 so forked deployments automatically
  // start from their own first study day with zero hardcoded launch date.
  let firstStudyDate: string | null = null;
  let totalStudyDays = 0;
  let totalStudied = 0;
  let totalReviewActions = 0;
  const logMap = new Map<string, { count: number; newCount: number }>();

  for (const r of (batch[1].results ?? []) as Array<{
    date: string;
    count: number;
    newCount: number;
    reviewActions: number;
  }>) {
    const date = String(r.date);
    const count = Number(r.count ?? 0);
    const newCount = Number(r.newCount ?? 0);
    const reviewActions = Number(r.reviewActions ?? 0);
    if (count > 0) {
      totalStudyDays += 1;
      firstStudyDate = pickEarliestStudyDate(firstStudyDate, date, todayKey);
    }
    totalStudied += newCount;
    totalReviewActions += reviewActions;
    logMap.set(date, { count, newCount });
  }

  let totalDurationSec = 0;
  const durationMap = new Map<string, number>();

  for (const r of (batch[2].results ?? []) as Array<{
    date: string;
    durationSec: number;
  }>) {
    const date = String(r.date);
    const durationSec = Number(r.durationSec ?? 0);
    if (durationSec > 0) {
      firstStudyDate = pickEarliestStudyDate(firstStudyDate, date, todayKey);
    }
    totalDurationSec += durationSec;
    durationMap.set(date, durationSec);
  }

  const defaultWindowStartIdx = todayIdx - 185;
  const rawFirstIdx = firstStudyDate
    ? studyDateKeyToDayIndex(firstStudyDate)
    : null;
  const clampedFirstIdx =
    rawFirstIdx !== null ? Math.min(todayIdx, rawFirstIdx) : null;
  const seriesStartIdx =
    clampedFirstIdx !== null
      ? Math.min(defaultWindowStartIdx, clampedFirstIdx)
      : defaultWindowStartIdx;
  const seriesStartKey = studyDayIndexToDateKey(seriesStartIdx);

  let runningCumulative = 0;
  for (const [date, log] of logMap) {
    if (date < seriesStartKey) {
      runningCumulative += log.newCount;
    }
  }

  const todayLog = logMap.get(todayKey);
  const todayDone = todayLog?.count ?? 0;
  const todayNew = todayLog?.newCount ?? 0;
  const todayReview = Math.max(0, todayDone - todayNew);
  const todayDurationSec = durationMap.get(todayKey) ?? 0;

  let streakDays = 0;
  // If user hasn't reviewed a word yet today, keep counting consecutive days ending yesterday
  let cursorIdx = todayDone > 0 ? todayIdx : todayIdx - 1;
  while ((logMap.get(studyDayIndexToDateKey(cursorIdx))?.count ?? 0) > 0) {
    streakDays += 1;
    cursorIdx -= 1;
  }

  const days: IStudyDay[] = [];
  for (let idx = seriesStartIdx; idx <= todayIdx; idx += 1) {
    const date = studyDayIndexToDateKey(idx);
    const log = logMap.get(date);
    const count = log?.count ?? 0;
    const newCount = log?.newCount ?? 0;
    const reviewCount = Math.max(0, count - newCount);
    const durationSec = durationMap.get(date) ?? 0;
    runningCumulative += newCount;
    days.push({
      date,
      count,
      newCount,
      reviewCount,
      durationSec,
      cumulativeCount: runningCumulative,
    });
  }

  return {
    totalDone,
    totalStudied,
    totalReviewActions,
    dueNow,
    activeReview,
    todayDone,
    todayNew,
    todayReview,
    todayDurationSec,
    totalDurationSec,
    totalStudyDays,
    streakDays,
    firstStudyDate,
    days,
  };
}

export async function reviewWordState(
  db: D1Queryable,
  params: {
    word: string;
    wordSlug?: string;
    grade: FsrsGrade;
    durationSec?: number;
  },
): Promise<{
  wordLower: string;
  memory: IWordMemorySnapshot;
  graduated: boolean;
  intervalLabel: string;
  undo: IWordUndoPayload;
}> {
  const rawNowMs = Date.now();
  const initialStudyDate = shanghaiStudyDateKey(rawNowMs);
  let row: Record<string, unknown> | null;
  if (params.wordSlug) {
    row = await db
      .prepare(
        `SELECT w.word,
                wm.wordLower AS memWordLower,
                wm.status, wm.dueAt, wm.stability, wm.difficulty,
                wm.elapsedDays, wm.scheduledDays,
                wm.reps, wm.lapses, wm.fsrsState, wm.lastReviewAt,
                wm.createdAt, wm.updatedAt,
                sl.studyDate AS logStudyDate,
                sl.actionCount AS logActionCount,
                sl.reviewCount AS logReviewCount,
                sl.isNew AS logIsNew,
                sl.firstAt AS logFirstAt,
                sl.lastAt AS logLastAt
         FROM "Word" w
         LEFT JOIN "WordMemory" wm ON wm.wordLower = LOWER(TRIM(w.word)) COLLATE NOCASE
         LEFT JOIN "StudyLog" sl ON sl.studyDate = ?2 AND sl.wordLower = LOWER(TRIM(w.word)) COLLATE NOCASE
         WHERE w.slug = ?1
         LIMIT 1`,
      )
      .bind(params.wordSlug, initialStudyDate)
      .first<Record<string, unknown>>();
  } else {
    const candidateLower = normalizeWordLower(params.word);
    if (!candidateLower) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "单词不能为空" });
    }
    row = await db
      .prepare(
        `SELECT w.word,
                wm.wordLower AS memWordLower,
                wm.status, wm.dueAt, wm.stability, wm.difficulty,
                wm.elapsedDays, wm.scheduledDays,
                wm.reps, wm.lapses, wm.fsrsState, wm.lastReviewAt,
                wm.createdAt, wm.updatedAt,
                sl.studyDate AS logStudyDate,
                sl.actionCount AS logActionCount,
                sl.reviewCount AS logReviewCount,
                sl.isNew AS logIsNew,
                sl.firstAt AS logFirstAt,
                sl.lastAt AS logLastAt
         FROM "Word" w
         LEFT JOIN "WordMemory" wm ON wm.wordLower = LOWER(TRIM(w.word)) COLLATE NOCASE
         LEFT JOIN "StudyLog" sl ON sl.studyDate = ?2 AND sl.wordLower = LOWER(TRIM(w.word)) COLLATE NOCASE
         WHERE w.word = ?1 COLLATE NOCASE
         LIMIT 1`,
      )
      .bind(candidateLower, initialStudyDate)
      .first<Record<string, unknown>>();
  }
  if (!row) {
    throw new TRPCError({ code: "NOT_FOUND", message: "未找到对应单词" });
  }

  const wordLower = normalizeWordLower(String(row.word ?? ""));
  if (!wordLower) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "单词不能为空" });
  }

  const hasPrevRow = row.memWordLower != null;
  const prev = hasPrevRow ? normalizeMemorySnapshot(row) : null;
  const prevMemoryRow = extractPrevMemoryRow(row);
  const prevUpdatedAt = hasPrevRow ? Number(row.updatedAt ?? 0) : null;
  const prevReps = hasPrevRow ? Number(row.reps ?? 0) : null;

  const nowMs =
    prevUpdatedAt !== null && rawNowMs <= prevUpdatedAt
      ? prevUpdatedAt + 1
      : rawNowMs;
  const { memory, graduated, intervalLabel, scheduledDays } = scheduleFsrsReview(
    prev,
    params.grade,
    nowMs,
  );
  const elapsedDays =
    prev?.lastReviewAt != null
      ? prev.fsrsState === 2
        ? Math.max(
            0,
            Math.floor((nowMs - prev.lastReviewAt) / DAY_MS),
            shanghaiStudyDayIndex(nowMs) - shanghaiStudyDayIndex(prev.lastReviewAt),
          )
        : Math.max(0, Math.floor((nowMs - prev.lastReviewAt) / DAY_MS))
      : 0;
  const dueAt = memory.dueAt ?? nowMs;

  const memoryStmt = hasPrevRow
    ? db
        .prepare(
          `UPDATE "WordMemory"
           SET status = ?2,
               dueAt = ?3,
               stability = ?4,
               difficulty = ?5,
               elapsedDays = ?6,
               scheduledDays = ?7,
               reps = ?8,
               lapses = ?9,
               fsrsState = ?10,
               lastReviewAt = ?11,
               updatedAt = ?11
           WHERE wordLower = ?1 COLLATE NOCASE
             AND updatedAt = ?12
             AND reps = ?13`,
        )
        .bind(
          wordLower,
          memory.status,
          dueAt,
          memory.stability,
          memory.difficulty,
          elapsedDays,
          scheduledDays,
          memory.reps,
          memory.lapses,
          memory.fsrsState,
          nowMs,
          prevUpdatedAt,
          prevReps,
        )
    : db
        .prepare(
          `INSERT INTO "WordMemory" (
             wordLower, status, dueAt, stability, difficulty,
             elapsedDays, scheduledDays, reps, lapses, fsrsState,
             lastReviewAt, createdAt, updatedAt
           ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?11, ?11)
           ON CONFLICT(wordLower) DO NOTHING`,
        )
        .bind(
          wordLower,
          memory.status,
          dueAt,
          memory.stability,
          memory.difficulty,
          elapsedDays,
          scheduledDays,
          memory.reps,
          memory.lapses,
          memory.fsrsState,
          nowMs,
        );

  const doneWordStmt = graduated
    ? db
        .prepare(
          `INSERT INTO "DoneWord" (wordSlug, createdAt, updatedAt)
           SELECT slug, ?2, ?2 FROM "Word"
           WHERE word = ?1 COLLATE NOCASE
             AND EXISTS (
               SELECT 1 FROM "WordMemory"
               WHERE wordLower = ?1 COLLATE NOCASE
                 AND updatedAt = ?2
                 AND reps = ?3
                 AND status = 'mastered'
             )
           ON CONFLICT(wordSlug) DO UPDATE SET updatedAt = excluded.updatedAt`,
        )
        .bind(wordLower, nowMs, memory.reps)
    : db
        .prepare(
          `DELETE FROM "DoneWord"
           WHERE wordSlug IN (SELECT slug FROM "Word" WHERE word = ?1 COLLATE NOCASE)
             AND EXISTS (
               SELECT 1 FROM "WordMemory"
               WHERE wordLower = ?1 COLLATE NOCASE
                 AND updatedAt = ?2
                 AND reps = ?3
                 AND status != 'mastered'
             )`,
        )
        .bind(wordLower, nowMs, memory.reps);

  const studyDate = shanghaiStudyDateKey(nowMs);
  let prevStudyLogRow: IWordUndoStudyLogRow | null;
  if (studyDate !== initialStudyDate) {
    const logRow = await db
      .prepare(
        `SELECT studyDate AS logStudyDate,
                actionCount AS logActionCount,
                reviewCount AS logReviewCount,
                isNew AS logIsNew,
                firstAt AS logFirstAt,
                lastAt AS logLastAt
         FROM "StudyLog"
         WHERE studyDate = ?1 AND wordLower = ?2 COLLATE NOCASE
         LIMIT 1`,
      )
      .bind(studyDate, wordLower)
      .first<Record<string, unknown>>();
    prevStudyLogRow = logRow ? extractPrevStudyLogRow(logRow) : null;
  } else {
    prevStudyLogRow = extractPrevStudyLogRow(row);
  }
  const studyLogStmt = db
    .prepare(
      `INSERT INTO "StudyLog" (studyDate, wordLower, actionCount, reviewCount, isNew, firstAt, lastAt)
       SELECT ?2, ?1, 1, 1,
              CASE WHEN EXISTS (
                SELECT 1 FROM "StudyLog" s2
                WHERE s2.wordLower = ?1 COLLATE NOCASE AND s2.studyDate < ?2
              ) THEN 0 ELSE 1 END,
              ?3, ?3
       WHERE changes() = 1
       ON CONFLICT(studyDate, wordLower) DO UPDATE SET
         actionCount = actionCount + 1,
         reviewCount = reviewCount + 1,
         lastAt = excluded.lastAt`,
    )
    .bind(wordLower, studyDate, nowMs);

  const durSec = Math.max(
    0,
    Math.min(300, Math.trunc(params.durationSec ?? 0)),
  );
  const statements: D1PreparedStatement[] = [memoryStmt, studyLogStmt];
  if (durSec > 0) {
    statements.push(
      db
        .prepare(
          `INSERT INTO "StudyDaily" (studyDate, durationSec, updatedAt)
           SELECT ?1, ?2, ?3
           WHERE changes() = 1
           ON CONFLICT(studyDate) DO UPDATE SET
             durationSec = durationSec + excluded.durationSec,
             updatedAt = excluded.updatedAt`,
        )
        .bind(studyDate, durSec, nowMs),
    );
  }
  statements.push(doneWordStmt);

  const batchRes = await db.batch(statements);
  if ((batchRes[0].meta?.changes ?? 0) === 0) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "学习记录刚被更新，请重试",
    });
  }

  const undo: IWordUndoPayload = {
    wordLower,
    studyDate,
    appliedDurationSec: durSec,
    afterHasStudyLog: true,
    expectedAfter: {
      exists: true,
      status: memory.status === "mastered" ? "mastered" : "review",
      updatedAt: nowMs,
      reps: memory.reps,
    },
    prevMemoryRow,
    prevStudyLogRow,
  };

  return { wordLower, memory, graduated, intervalLabel, undo };
}

export async function setWordDoneState(
  db: D1Queryable,
  wordSlug: string,
  done: boolean,
  durationSec?: number,
): Promise<{
  wordSlug: string;
  wordLower: string;
  done: boolean;
  memory: IWordMemorySnapshot;
  undo: IWordUndoPayload | null;
}> {
  const now = Date.now();
  const studyDate = shanghaiStudyDateKey(now);
  const wordRow = await db
    .prepare(
      `SELECT w.word,
              wm.wordLower AS memWordLower,
              wm.status, wm.dueAt, wm.stability, wm.difficulty,
              wm.elapsedDays, wm.scheduledDays,
              wm.reps, wm.lapses, wm.fsrsState, wm.lastReviewAt,
              wm.createdAt, wm.updatedAt,
              sl.studyDate AS logStudyDate,
              sl.actionCount AS logActionCount,
              sl.reviewCount AS logReviewCount,
              sl.isNew AS logIsNew,
              sl.firstAt AS logFirstAt,
              sl.lastAt AS logLastAt
       FROM "Word" w
       LEFT JOIN "WordMemory" wm ON wm.wordLower = LOWER(TRIM(w.word)) COLLATE NOCASE
       LEFT JOIN "StudyLog" sl ON sl.studyDate = ?2 AND sl.wordLower = LOWER(TRIM(w.word)) COLLATE NOCASE
       WHERE w.slug = ?1
       LIMIT 1`,
    )
    .bind(wordSlug, studyDate)
    .first<Record<string, unknown>>();
  if (!wordRow) {
    throw new TRPCError({ code: "NOT_FOUND", message: "未找到对应单词" });
  }

  const wordLower = normalizeWordLower(String(wordRow.word ?? ""));
  if (!wordLower) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "单词不能为空" });
  }
  const prevMemoryRow = extractPrevMemoryRow(wordRow);
  const prevStudyLogRow = extractPrevStudyLogRow(wordRow);

  if (done) {
    const dueAt = nextStudyDayStartMs(now, 30);
    const durSec = Math.max(0, Math.min(300, Math.trunc(durationSec ?? 0)));
    const statements: D1PreparedStatement[] = [
      db
        .prepare(
          `INSERT INTO "WordMemory" (
             wordLower, status, dueAt, stability, difficulty,
             elapsedDays, scheduledDays, reps, lapses, fsrsState,
             lastReviewAt, createdAt, updatedAt
           ) VALUES (?1, 'mastered', ?2, 30, 5, 0, 30, 1, 0, 2, ?3, ?3, ?3)
           ON CONFLICT(wordLower) DO UPDATE SET
             status = 'mastered',
             dueAt = excluded.dueAt,
             stability = 30,
             difficulty = 5,
             elapsedDays = 0,
             scheduledDays = 30,
             reps = MAX(1, "WordMemory".reps),
             fsrsState = 2,
             lastReviewAt = MAX(excluded.lastReviewAt, "WordMemory".updatedAt + 1),
             updatedAt = MAX(excluded.updatedAt, "WordMemory".updatedAt + 1)
           WHERE "WordMemory".status != 'mastered'
           RETURNING status, dueAt, stability, difficulty, reps, lapses, fsrsState, lastReviewAt, updatedAt`,
        )
        .bind(wordLower, dueAt, now),
      db
        .prepare(
          `INSERT INTO "StudyLog" (studyDate, wordLower, actionCount, reviewCount, isNew, firstAt, lastAt)
           SELECT ?1, ?2, 1, 0,
                  CASE WHEN EXISTS (
                    SELECT 1 FROM "StudyLog" s2
                    WHERE s2.wordLower = ?2 COLLATE NOCASE AND s2.studyDate < ?1
                  ) THEN 0 ELSE 1 END,
                  ?3, ?3
           WHERE changes() = 1
           ON CONFLICT(studyDate, wordLower) DO UPDATE SET
             actionCount = actionCount + 1,
             lastAt = excluded.lastAt`,
        )
        .bind(studyDate, wordLower, now),
    ];
    if (durSec > 0) {
      statements.push(
        db
          .prepare(
            `INSERT INTO "StudyDaily" (studyDate, durationSec, updatedAt)
             SELECT ?1, ?2, ?3
             WHERE changes() = 1
             ON CONFLICT(studyDate) DO UPDATE SET
               durationSec = durationSec + excluded.durationSec,
               updatedAt = excluded.updatedAt`,
          )
          .bind(studyDate, durSec, now),
      );
    }
    statements.push(
      db
        .prepare(
          `INSERT INTO "DoneWord" (wordSlug, createdAt, updatedAt)
           SELECT slug, ?2, ?2 FROM "Word" WHERE word = ?1 COLLATE NOCASE
           ON CONFLICT(wordSlug) DO NOTHING`,
        )
        .bind(wordLower, now),
    );
    const batchRes = await db.batch(statements);
    const didChange = (batchRes[0].meta?.changes ?? 0) > 0;
    let memoryRow = (batchRes[0].results?.[0] ?? null) as Record<
      string,
      unknown
    > | null;
    if (!memoryRow && !didChange) {
      memoryRow = await db
        .prepare(
          `SELECT status, dueAt, stability, difficulty, reps, lapses, fsrsState, lastReviewAt
           FROM "WordMemory"
           WHERE wordLower = ?1 COLLATE NOCASE
           LIMIT 1`,
        )
        .bind(wordLower)
        .first<Record<string, unknown>>();
    }
    const memory = normalizeMemorySnapshot(memoryRow);
    const undo: IWordUndoPayload | null = didChange
      ? {
          wordLower,
          studyDate,
          appliedDurationSec: durSec,
          afterHasStudyLog: true,
          expectedAfter: {
            exists: true,
            status: "mastered",
            updatedAt: Number(memoryRow?.updatedAt ?? now),
            reps: memory.reps,
          },
          prevMemoryRow,
          prevStudyLogRow,
        }
      : null;
    return { wordSlug, wordLower, done: true, memory, undo };
  }

  const batchRes = await db.batch([
    db
      .prepare(
        `DELETE FROM "WordMemory" WHERE wordLower = ?1 COLLATE NOCASE AND status = 'mastered'`,
      )
      .bind(wordLower),
    db
      .prepare(
        `DELETE FROM "StudyLog"
         WHERE studyDate = ?1
           AND wordLower = ?2 COLLATE NOCASE
           AND reviewCount = 0
           AND actionCount <= 1
           AND changes() = 1`,
      )
      .bind(studyDate, wordLower),
    db
      .prepare(
        `DELETE FROM "DoneWord"
         WHERE wordSlug IN (SELECT slug FROM "Word" WHERE word = ?1 COLLATE NOCASE)
           AND NOT EXISTS (
             SELECT 1 FROM "WordMemory"
             WHERE wordLower = ?1 COLLATE NOCASE
               AND status = 'mastered'
           )`,
      )
      .bind(wordLower),
  ]);
  const didDeleteMemory = (batchRes[0].meta?.changes ?? 0) > 0;
  const didDeleteLog = (batchRes[1].meta?.changes ?? 0) > 0;
  if (!didDeleteMemory) {
    const currentRow = await db
      .prepare(
        `SELECT status FROM "WordMemory" WHERE wordLower = ?1 COLLATE NOCASE LIMIT 1`,
      )
      .bind(wordLower)
      .first<{ status: string }>();
    if (currentRow && currentRow.status !== "mastered") {
      throw new TRPCError({
        code: "CONFLICT",
        message: "学习记录刚被更新，请重试",
      });
    }
  }
  const undo: IWordUndoPayload | null = didDeleteMemory
    ? {
        wordLower,
        studyDate,
        appliedDurationSec: 0,
        afterHasStudyLog: prevStudyLogRow !== null && !didDeleteLog,
        expectedAfter: { exists: false },
        prevMemoryRow,
        prevStudyLogRow,
      }
    : null;
  return { wordSlug, wordLower, done: false, memory: EMPTY_WORD_MEMORY, undo };
}

export async function undoWordAction(
  db: D1Queryable,
  undo: IWordUndoPayload,
): Promise<{ wordLower: string; memory: IWordMemorySnapshot }> {
  const wordLower = normalizeWordLower(undo.wordLower);
  if (!wordLower) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "单词不能为空" });
  }

  let memStmt: D1PreparedStatement;
  if (undo.expectedAfter.exists) {
    if (undo.prevMemoryRow === null) {
      memStmt = db
        .prepare(
          `DELETE FROM "WordMemory"
           WHERE wordLower = ?1 COLLATE NOCASE
             AND updatedAt = ?2
             AND reps = ?3
             AND status = ?4`,
        )
        .bind(
          wordLower,
          undo.expectedAfter.updatedAt,
          undo.expectedAfter.reps,
          undo.expectedAfter.status,
        );
    } else {
      const prev = undo.prevMemoryRow;
      memStmt = db
        .prepare(
          `UPDATE "WordMemory"
           SET status = ?5,
               dueAt = ?6,
               stability = ?7,
               difficulty = ?8,
               elapsedDays = ?9,
               scheduledDays = ?10,
               reps = ?11,
               lapses = ?12,
               fsrsState = ?13,
               lastReviewAt = ?14,
               createdAt = ?15,
               updatedAt = ?16
           WHERE wordLower = ?1 COLLATE NOCASE
             AND updatedAt = ?2
             AND reps = ?3
             AND status = ?4`,
        )
        .bind(
          wordLower,
          undo.expectedAfter.updatedAt,
          undo.expectedAfter.reps,
          undo.expectedAfter.status,
          prev.status,
          prev.dueAt,
          prev.stability,
          prev.difficulty,
          prev.elapsedDays,
          prev.scheduledDays,
          prev.reps,
          prev.lapses,
          prev.fsrsState,
          prev.lastReviewAt,
          prev.createdAt,
          prev.updatedAt,
        );
    }
  } else {
    if (undo.prevMemoryRow === null) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "缺少可恢复的记忆状态",
      });
    }
    const prev = undo.prevMemoryRow;
    memStmt = db
      .prepare(
        `INSERT INTO "WordMemory" (
           wordLower, status, dueAt, stability, difficulty,
           elapsedDays, scheduledDays, reps, lapses, fsrsState,
           lastReviewAt, createdAt, updatedAt
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
         ON CONFLICT(wordLower) DO NOTHING`,
      )
      .bind(
        wordLower,
        prev.status,
        prev.dueAt,
        prev.stability,
        prev.difficulty,
        prev.elapsedDays,
        prev.scheduledDays,
        prev.reps,
        prev.lapses,
        prev.fsrsState,
        prev.lastReviewAt,
        prev.createdAt,
        prev.updatedAt,
      );
  }

  const step1 = await memStmt.run();
  if ((step1.meta?.changes ?? 0) === 0) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "学习记录刚被更新，无法撤销",
    });
  }

  const sideEffects: D1PreparedStatement[] = [];
  if (undo.prevMemoryRow?.status === "mastered") {
    sideEffects.push(
      db
        .prepare(
          `INSERT INTO "DoneWord" (wordSlug, createdAt, updatedAt)
           SELECT slug, ?2, ?3 FROM "Word" WHERE word = ?1 COLLATE NOCASE
           ON CONFLICT(wordSlug) DO UPDATE SET updatedAt = excluded.updatedAt`,
        )
        .bind(
          wordLower,
          undo.prevMemoryRow.createdAt,
          undo.prevMemoryRow.updatedAt,
        ),
    );
  } else {
    sideEffects.push(
      db
        .prepare(
          `DELETE FROM "DoneWord"
           WHERE wordSlug IN (SELECT slug FROM "Word" WHERE word = ?1 COLLATE NOCASE)`,
        )
        .bind(wordLower),
    );
  }

  if (undo.prevStudyLogRow === null) {
    sideEffects.push(
      db
        .prepare(
          `DELETE FROM "StudyLog"
           WHERE studyDate = ?1 AND wordLower = ?2 COLLATE NOCASE`,
        )
        .bind(undo.studyDate, wordLower),
    );
  } else {
    const log = undo.prevStudyLogRow;
    sideEffects.push(
      db
        .prepare(
          `INSERT INTO "StudyLog" (studyDate, wordLower, actionCount, reviewCount, isNew, firstAt, lastAt)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
           ON CONFLICT(studyDate, wordLower) DO UPDATE SET
             actionCount = excluded.actionCount,
             reviewCount = excluded.reviewCount,
             isNew = excluded.isNew,
             firstAt = excluded.firstAt,
             lastAt = excluded.lastAt`,
        )
        .bind(
          undo.studyDate,
          wordLower,
          log.actionCount,
          log.reviewCount,
          log.isNew,
          log.firstAt,
          log.lastAt,
        ),
    );
  }

  const appliedDurationSec = Math.min(
    300,
    Math.max(0, Math.trunc(undo.appliedDurationSec)),
  );
  if (appliedDurationSec > 0) {
    sideEffects.push(
      db
        .prepare(
          `UPDATE "StudyDaily"
           SET durationSec = MAX(0, durationSec - ?2),
               updatedAt = ?3
           WHERE studyDate = ?1`,
        )
        .bind(undo.studyDate, appliedDurationSec, Date.now()),
    );
  }

  await db.batch(sideEffects);

  return {
    wordLower,
    memory: undo.prevMemoryRow
      ? normalizeMemorySnapshot(undo.prevMemoryRow)
      : EMPTY_WORD_MEMORY,
  };
}

export async function setBookStarState(
  db: D1Queryable,
  bookSlug: string,
  starred: boolean,
): Promise<{ bookSlug: string; starred: boolean }> {
  const now = Date.now();
  if (starred) {
    await db
      .prepare(
        `INSERT INTO "StarBook" (bookSlug, createdAt, updatedAt)
         VALUES (?1, ?2, ?2)
         ON CONFLICT(bookSlug) DO UPDATE SET updatedAt = excluded.updatedAt`,
      )
      .bind(bookSlug, now)
      .run();
  } else {
    await db
      .prepare(`DELETE FROM "StarBook" WHERE bookSlug = ?1`)
      .bind(bookSlug)
      .run();
  }
  return { bookSlug, starred };
}

export async function setStarBooksBatch(
  db: D1Queryable,
  bookSlugs: string[],
): Promise<{ starBooks: string[] }> {
  if (bookSlugs.length === 0) {
    await db.prepare(`DELETE FROM "StarBook"`).run();
    return { starBooks: [] };
  }

  const uniqueSlugs: string[] = [];
  const seen = new Set<string>();
  for (const raw of bookSlugs) {
    const slug = raw.trim();
    if (!slug) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "包含空的词书标识",
      });
    }
    if (seen.has(slug)) continue;
    seen.add(slug);
    uniqueSlugs.push(slug);
  }

  const placeholders = uniqueSlugs.map((_, idx) => `?${idx + 1}`).join(", ");
  const existingRes = await db
    .prepare(`SELECT slug FROM "Book" WHERE slug IN (${placeholders})`)
    .bind(...uniqueSlugs)
    .all<{ slug: string }>();
  const existingSet = new Set(
    (existingRes.results ?? []).map((r) => String(r.slug)),
  );
  const unknownSlugs = uniqueSlugs.filter((slug) => !existingSet.has(slug));
  if (unknownSlugs.length > 0) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `存在未知词书：${unknownSlugs.slice(0, 5).join("、")}`,
    });
  }

  const now = Date.now();
  const statements: D1PreparedStatement[] = [
    db
      .prepare(`DELETE FROM "StarBook" WHERE bookSlug NOT IN (${placeholders})`)
      .bind(...uniqueSlugs),
    ...uniqueSlugs.map((slug, idx) =>
      db
        .prepare(
          `INSERT INTO "StarBook" (bookSlug, createdAt, updatedAt)
           VALUES (?1, ?2, ?2)
           ON CONFLICT(bookSlug) DO UPDATE SET updatedAt = excluded.updatedAt`,
        )
        .bind(slug, now + (uniqueSlugs.length - idx)),
    ),
  ];

  await db.batch(statements);
  return { starBooks: uniqueSlugs };
}
