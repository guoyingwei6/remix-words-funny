import type {
  FsrsGrade,
  IWordMemorySnapshot,
  MemoryStatus,
} from "./types";

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
// Study day rolls over at 04:00 Asia/Shanghai (UTC+8), i.e., UTC + 4h
export const STUDY_DAY_OFFSET_MS = 4 * 60 * 60 * 1000;

export const MASTERY_STABILITY_DAYS = 21;

export function shanghaiStudyDayIndex(tsMs: number): number {
  return Math.floor((tsMs + STUDY_DAY_OFFSET_MS) / DAY_MS);
}

export function shanghaiStudyDateKey(tsMs: number): string {
  return new Date(tsMs + STUDY_DAY_OFFSET_MS).toISOString().slice(0, 10);
}

export function studyDayIndexToDateKey(dayIdx: number): string {
  return new Date(dayIdx * DAY_MS).toISOString().slice(0, 10);
}

export function nextStudyDayStartMs(
  nowMs: number,
  addDays: number = 1,
): number {
  return (shanghaiStudyDayIndex(nowMs) + addDays) * DAY_MS - STUDY_DAY_OFFSET_MS;
}

export const EMPTY_WORD_MEMORY: IWordMemorySnapshot = {
  status: "new",
  dueAt: null,
  stability: 0,
  difficulty: 5,
  reps: 0,
  lapses: 0,
  fsrsState: 0,
  lastReviewAt: null,
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function roundMetric(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

export function scheduleFsrsReview(
  prev: IWordMemorySnapshot | null,
  grade: FsrsGrade,
  nowMs: number = Date.now(),
): {
  memory: IWordMemorySnapshot;
  graduated: boolean;
  intervalLabel: string;
  scheduledDays: number;
} {
  const hasMasteredKeep = prev !== null && prev.status === "mastered" && grade === "good";
  if (hasMasteredKeep) {
    const nextStability = roundMetric(Math.max(prev.stability, 30));
    const keptDays = Math.max(30, Math.round(nextStability));
    return {
      memory: {
        status: "mastered",
        dueAt: nextStudyDayStartMs(nowMs, keptDays),
        stability: nextStability,
        difficulty: prev.difficulty || 5,
        reps: (prev.reps || 1) + 1,
        lapses: prev.lapses || 0,
        fsrsState: 2,
        lastReviewAt: nowMs,
      },
      graduated: true,
      intervalLabel: "保持",
      scheduledDays: keptDays,
    };
  }

  const hasReviewHistory =
    prev !== null &&
    prev.status === "review" &&
    prev.reps > 0 &&
    prev.stability > 0;

  let nextStability: number;
  let nextDifficulty: number;
  let nextReps: number;
  let nextLapses: number;
  let nextFsrsState: number;
  let dueAt: number;
  let scheduledDays = 0;

  if (!hasReviewHistory) {
    nextReps = (prev?.reps ?? 0) + 1;
    nextLapses =
      (prev?.lapses ?? 0) +
      (grade === "again" && prev !== null && prev.reps > 0 ? 1 : 0);

    if (grade === "again") {
      nextStability = 0.5;
      nextDifficulty = 6.8;
      nextFsrsState = 1;
      dueAt = nowMs + 10 * MINUTE_MS;
    } else if (grade === "hard") {
      nextStability = 2.0;
      nextDifficulty = 5.6;
      nextFsrsState = 2;
      scheduledDays = 2;
      dueAt = nextStudyDayStartMs(nowMs, scheduledDays);
    } else {
      nextStability = 4.0;
      nextDifficulty = 4.8;
      nextFsrsState = 2;
      scheduledDays = 4;
      dueAt = nextStudyDayStartMs(nowMs, scheduledDays);
    }
  } else {
    const s = prev.stability;
    const d = prev.difficulty;
    const elapsedDays = prev.lastReviewAt
      ? prev.fsrsState === 2
        ? Math.max(
            0,
            (nowMs - prev.lastReviewAt) / DAY_MS,
            shanghaiStudyDayIndex(nowMs) - shanghaiStudyDayIndex(prev.lastReviewAt),
          )
        : Math.max(0, (nowMs - prev.lastReviewAt) / DAY_MS)
      : 0;
    const r = Math.pow(1 + elapsedDays / (9 * s), -1);

    nextReps = prev.reps + 1;
    nextLapses = prev.lapses + (grade === "again" ? 1 : 0);

    if (grade === "again") {
      nextStability = Math.max(0.25, Math.min(s * 0.35, 2));
      nextDifficulty = clamp(d + 0.8, 1, 10);
      nextFsrsState = 3;
      dueAt = nowMs + 10 * MINUTE_MS;
    } else if (grade === "hard") {
      nextStability = Math.max(1, s * (1 + 0.25 * (1 - r) + 0.15));
      nextDifficulty = clamp(d + 0.25, 1, 10);
      nextFsrsState = 2;
      scheduledDays = Math.max(1, Math.round(nextStability));
      dueAt = nextStudyDayStartMs(nowMs, scheduledDays);
    } else {
      const growth = s * (1 + (11 - d) * 0.14 * (0.4 + 0.8 * (1 - r)));
      nextStability = Math.max(2, growth, Math.max(s, 1) * 1.45);
      nextDifficulty = clamp(d - 0.15, 1, 10);
      nextFsrsState = 2;
      scheduledDays = Math.max(2, Math.round(nextStability));
      dueAt = nextStudyDayStartMs(nowMs, scheduledDays);
    }
  }

  nextStability = roundMetric(nextStability);
  nextDifficulty = roundMetric(nextDifficulty);

  const graduated =
    grade === "good" &&
    nextReps >= 2 &&
    nextStability >= MASTERY_STABILITY_DAYS;
  const status: MemoryStatus = graduated ? "mastered" : "review";
  const intervalLabel =
    grade === "again"
      ? "10分钟"
      : graduated
        ? `${scheduledDays}天·毕业`
        : `${scheduledDays}天`;

  return {
    memory: {
      status,
      dueAt,
      stability: nextStability,
      difficulty: nextDifficulty,
      reps: nextReps,
      lapses: nextLapses,
      fsrsState: nextFsrsState,
      lastReviewAt: nowMs,
    },
    graduated,
    intervalLabel,
    scheduledDays,
  };
}

export function previewFsrsIntervals(
  prev: IWordMemorySnapshot | null,
  nowMs: number = Date.now(),
): { again: string; hard: string; good: string } {
  return {
    again: scheduleFsrsReview(prev, "again", nowMs).intervalLabel,
    hard: scheduleFsrsReview(prev, "hard", nowMs).intervalLabel,
    good: scheduleFsrsReview(prev, "good", nowMs).intervalLabel,
  };
}

export function formatMemoryRowBadge(
  status: MemoryStatus,
  dueAt: number | null,
  nowMs: number = Date.now(),
): string {
  if (status !== "review") return "";
  if (dueAt === null || dueAt <= nowMs) return "待复习";
  const remainingMs = dueAt - nowMs;
  if (remainingMs < 60 * MINUTE_MS) {
    return `${Math.max(1, Math.ceil(remainingMs / MINUTE_MS))}分钟后`;
  }
  const dayDiff = shanghaiStudyDayIndex(dueAt) - shanghaiStudyDayIndex(nowMs);
  if (dayDiff <= 0) return "今日稍后";
  return `${dayDiff}天后`;
}
