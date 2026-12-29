export type DueScope = "book" | "all";
export type FsrsGrade = "again" | "hard" | "good";
export type MemoryStatus = "new" | "review" | "mastered";

export type IWordMemorySnapshot = {
  status: MemoryStatus;
  dueAt: number | null;
  stability: number;
  difficulty: number;
  reps: number;
  lapses: number;
  fsrsState: number;
  lastReviewAt: number | null;
};

export type IWordUndoMemoryRow = {
  status: "review" | "mastered";
  dueAt: number;
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  reps: number;
  lapses: number;
  fsrsState: number;
  lastReviewAt: number | null;
  createdAt: number;
  updatedAt: number;
};

export type IWordUndoStudyLogRow = {
  actionCount: number;
  reviewCount: number;
  isNew: number;
  firstAt: number;
  lastAt: number;
};

export type IWordUndoExpectedAfter =
  | {
      exists: true;
      status: "review" | "mastered";
      updatedAt: number;
      reps: number;
    }
  | {
      exists: false;
    };

export type IWordUndoPayload = {
  wordLower: string;
  studyDate: string;
  appliedDurationSec: number;
  afterHasStudyLog: boolean;
  expectedAfter: IWordUndoExpectedAfter;
  prevMemoryRow: IWordUndoMemoryRow | null;
  prevStudyLogRow: IWordUndoStudyLogRow | null;
};

export type IBookItem = {
  id: number;
  slug: string;
  cover: string;
  name: string;
  wordsCount: number;
  doneCount: number;
  dueCount: number;
  reviewCount: number;
};

export type IBookCatalogItem = Omit<
  IBookItem,
  "doneCount" | "dueCount" | "reviewCount"
>;

export type IBooksWithProgress = {
  allBooks: IBookItem[];
  starBooks: string[];
  totalDone: number;
  totalDue: number;
  totalReview: number;
  todayDone: number;
};

export type IWordRow = {
  id: number;
  bookSlug: string;
  bookName?: string;
  slug: string;
  word: string;
  usPronounce: string;
  ukPronounce: string;
  remember: string;
  isDone: boolean;
  memoryStatus: MemoryStatus;
  dueAt: number | null;
  lapses?: number;
  transPreview: string;
};

export type BookCategoryId =
  | "ielts"
  | "toefl"
  | "kaoyan"
  | "cet6"
  | "cet4"
  | "gre"
  | "gmat"
  | "sat"
  | "tem8"
  | "tem4"
  | "business"
  | "senior"
  | "junior"
  | "primary";

export type IWordsPage = {
  items: IWordRow[];
  nextCursor: number | null;
};

export type ISearchScope = "book" | "all";

export type ISearchWordsPage = {
  items: IWordRow[];
  nextCursor: number | null;
  mode: "zh" | "prefix" | "contains" | "topic" | "cefr" | "empty";
};

export type IWordTranslation = {
  id: number;
  pos: string;
  transCn: string;
  transEn: string;
};

export type IWordTextItem = {
  id: number;
  content: string;
  transCn: string;
};

export type IWordPosTextItem = {
  id: number;
  pos: string;
  content: string;
  transCn: string;
};

export type IWordAtlasExample = {
  en: string;
  zh: string;
  kind: "daily" | "ielts";
  audioUrl: string | null;
};

export type IWordAtlasInfo = {
  atlasId: string;
  cefr: string;
  topic: string;
  topicZh: string;
  tip: string;
  illustrationUrl: string | null;
  ukAudioUrl: string | null;
  usAudioUrl: string | null;
  examples: IWordAtlasExample[];
};

export type IWordStaticBundle = {
  word: {
    id: number;
    bookSlug: string;
    bookName: string;
    slug: string;
    word: string;
    usPronounce: string;
    ukPronounce: string;
    remember: string;
  };
  translations: IWordTranslation[];
  phrases: IWordTextItem[];
  sentences: IWordTextItem[];
  synonyms: IWordPosTextItem[];
  cognates: IWordPosTextItem[];
  atlas: IWordAtlasInfo | null;
};

export type IWordBundle = IWordStaticBundle & {
  isDone: boolean;
  memory: IWordMemorySnapshot;
};

export type IStudyDay = {
  date: string;
  count: number;
  newCount: number;
  reviewCount: number;
  durationSec: number;
  cumulativeCount: number;
};

export type IStudyStats = {
  totalDone: number;
  totalStudied: number;
  totalReviewActions: number;
  dueNow: number;
  activeReview: number;
  todayDone: number;
  todayNew: number;
  todayReview: number;
  todayDurationSec: number;
  totalDurationSec: number;
  totalStudyDays: number;
  streakDays: number;
  /** Earliest valid study date (YYYY-MM-DD, UTC+8 04:00 boundary) in D1 StudyLog/StudyDaily; null when no study records exist yet (fork-friendly, zero hardcoded launch date). */
  firstStudyDate: string | null;
  days: IStudyDay[];
};

export type IPageWordsParams = { bookSlug: string };

export enum ListTabType {
  ALL = "ALL",
  UNDONE = "UNDONE",
  DUE = "DUE",
  DONE = "DONE",
}

export type ViewMode = "list" | "flashcard";
export type AutoPlayMode = "off" | "uk" | "us";
