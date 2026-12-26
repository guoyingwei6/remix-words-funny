import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAtom } from "jotai";
import { ExternalLink, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { shanghaiStudyDateKey, studyDayIndexToDateKey } from "~/common/fsrs";
import { isStatsModalOpenAtom } from "~/common/store";
import { trpcClient } from "~/common/trpc";
import type { AutoPlayMode, IStudyDay } from "~/common/types";
import type { AppTheme } from "~/hooks/useAppTheme";

type ModalTab = "stats" | "prefs";
type ChartMetric = "daily" | "cumulative" | "duration";
type ChartRange = 14 | 30 | 90 | "all";

const TOTAL_WEEKS = 26;
const HEAT_CELL = 15;
const HEAT_GAP = 4;
const HEAT_STEP = HEAT_CELL + HEAT_GAP;
const HEAT_LEFT = 22;
const HEAT_TOP = 18;
const HEAT_GRID_W = TOTAL_WEEKS * HEAT_STEP - HEAT_GAP;
const HEAT_GRID_H = 7 * HEAT_STEP - HEAT_GAP;
const HEAT_SVG_W = HEAT_LEFT + HEAT_GRID_W + 2;
const HEAT_SVG_H = HEAT_TOP + HEAT_GRID_H + 2;
const MIN_MONTH_LABEL_GAP = 32;
const HEAT_LEGEND_LEVELS = [0, 1, 2, 3, 4] as const;

const WEEKDAY_LABELS = [
  { row: 0, label: "一" },
  { row: 2, label: "三" },
  { row: 4, label: "五" },
] as const;

const SHORTCUTS = [
  { keys: "J / ↓", desc: "下一个单词" },
  { keys: "K / ↑", desc: "上一个单词" },
  { keys: "Space", desc: "播放发音 / 揭晓释义" },
  { keys: "A/S/D · 1/2/3", desc: "忘了 / 模糊 / 记得" },
  { keys: "F / 4 / M", desc: "直接掌握 / 取消" },
  { keys: "Z / ⌘Z", desc: "撤销上一步评分或掌握" },
  { keys: "H", desc: "切换列表释义遮罩" },
  { keys: "/", desc: "打开并聚焦搜索" },
] as const;

function safeNonNegative(value: number | undefined | null): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : 0;
}

function heatColor(count: number): string {
  if (count <= 0) return "var(--heat-0)";
  if (count <= 5) return "var(--heat-1)";
  if (count <= 15) return "var(--heat-2)";
  if (count <= 30) return "var(--heat-3)";
  return "var(--heat-4)";
}

function formatDurationCompact(totalSec: number): string {
  const s = Math.round(safeNonNegative(totalSec));
  if (s <= 0) return "0 分钟";
  if (s < 60) return `${s} 秒`;
  if (s < 3600) return `${Math.round(s / 60)} 分钟`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h} 小时 ${m} 分`;
}

function formatDurationExact(totalSec: number): string {
  const s = Math.round(safeNonNegative(totalSec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m} 分 ${rem} 秒`;
}

function formatDurationHeat(totalSec: number): string {
  const s = Math.round(safeNonNegative(totalSec));
  if (s <= 0) return "0 分钟";
  if (s < 60) return `${s} 秒`;
  return `${Math.round(s / 60)} 分钟`;
}

function formatMonthDay(dateKey: string): string {
  return dateKey.length >= 10 ? dateKey.slice(5, 10) : dateKey;
}

function dateKeyToDayIndex(dateKey: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return null;
  const ms = Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
  );
  return Number.isFinite(ms) ? Math.floor(ms / 86_400_000) : null;
}

function emptyStudyDay(date: string): IStudyDay {
  return {
    date,
    count: 0,
    newCount: 0,
    reviewCount: 0,
    durationSec: 0,
    cumulativeCount: 0,
  };
}

export function StatsModal({
  themeMode,
  setThemeMode,
  autoPlay,
  setAutoPlay,
}: {
  themeMode: AppTheme;
  setThemeMode: (mode: AppTheme) => void;
  autoPlay: AutoPlayMode;
  setAutoPlay: (mode: AutoPlayMode) => void;
}) {
  const [open, setOpen] = useAtom(isStatsModalOpenAtom);
  const queryClient = useQueryClient();
  const [nowMs, setNowMs] = useState<number>(() => 0);
  const [activeTab, setActiveTab] = useState<ModalTab>("stats");
  const [chartMetric, setChartMetric] = useState<ChartMetric>("cumulative");
  const [chartRange, setChartRange] = useState<ChartRange>(30);
  const [selectedHeatDate, setSelectedHeatDate] = useState<string | null>(null);
  const [selectedChartDate, setSelectedChartDate] = useState<string | null>(
    null,
  );

  const wasOpenRef = useRef(false);
  const lastOpenDateRef = useRef<string | null>(null);
  const heatScrollRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);
  const heatCellRefs = useRef<Map<string, SVGRectElement>>(new Map());

  const statsQuery = useQuery(
    trpcClient.loader.getStudyStats.queryOptions(undefined, {
      enabled: open,
    }),
  );

  useEffect(() => {
    if (!open) {
      const prev = prevFocusRef.current;
      prevFocusRef.current = null;
      if (prev && prev.isConnected) {
        prev.focus();
      }
      return;
    }

    prevFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const timer = window.setTimeout(() => {
      const activeBtn = dialogRef.current?.querySelector<HTMLElement>(
        '[role="tab"][aria-selected="true"]',
      );
      (activeBtn ?? dialogRef.current)?.focus();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = open;
    if (!open) return;

    if (!wasOpen) {
      setActiveTab("stats");
      setSelectedHeatDate(null);
      setSelectedChartDate(null);
    }

    const now = Date.now();
    setNowMs(now);
    const todayKey = shanghaiStudyDateKey(now);
    if (
      lastOpenDateRef.current !== null &&
      lastOpenDateRef.current !== todayKey
    ) {
      void queryClient.invalidateQueries(
        trpcClient.loader.getStudyStats.pathFilter(),
      );
    }
    lastOpenDateRef.current = todayKey;

    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
        return;
      }
      if (e.key !== "Tab") return;
      const root = dialogRef.current;
      if (!root) return;
      const focusables = Array.from(
        root.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.getClientRects().length > 0);
      if (focusables.length === 0) {
        e.preventDefault();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const activeEl = document.activeElement;
      if (!(activeEl instanceof Node) || !root.contains(activeEl)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && activeEl === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && activeEl === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, setOpen, queryClient]);

  useEffect(() => {
    if (!open || activeTab !== "stats") return;
    const el = heatScrollRef.current;
    if (el) {
      el.scrollLeft = el.scrollWidth;
    }
  }, [open, activeTab, statsQuery.data]);

  const serverTodayKey =
    statsQuery.data?.days && statsQuery.data.days.length > 0
      ? statsQuery.data.days[statsQuery.data.days.length - 1].date
      : "";
  const todayKey =
    serverTodayKey || (nowMs > 0 ? shanghaiStudyDateKey(nowMs) : "");

  const heatmap = useMemo(() => {
    const todayIdx = todayKey ? dateKeyToDayIndex(todayKey) : null;
    if (todayIdx === null) {
      return {
        cells: [] as Array<{ x: number; y: number; day: IStudyDay }>,
        monthLabels: [] as Array<{ x: number; label: string }>,
        cellMap: new Map<string, IStudyDay>(),
      };
    }

    const dayMap = new Map<string, IStudyDay>();
    for (const d of statsQuery.data?.days ?? []) {
      dayMap.set(d.date, d);
    }

    const todayDowMon = (new Date(todayIdx * 86_400_000).getUTCDay() + 6) % 7;
    const startIdx = todayIdx - ((TOTAL_WEEKS - 1) * 7 + todayDowMon);

    const cells: Array<{ x: number; y: number; day: IStudyDay }> = [];
    const rawMonthCandidates: Array<{ x: number; label: string; isStart: boolean }> =
      [];
    const cellMap = new Map<string, IStudyDay>();

    for (let w = 0; w < TOTAL_WEEKS; w++) {
      let firstDateInWeek: string | null = null;
      let monthStartLabel: string | null = null;

      for (let d = 0; d < 7; d++) {
        const dayIdx = startIdx + w * 7 + d;
        if (dayIdx > todayIdx) continue;
        const date = studyDayIndexToDateKey(dayIdx);
        if (firstDateInWeek === null) firstDateInWeek = date;
        if (date.endsWith("-01")) {
          const monthNum = Number(date.slice(5, 7));
          monthStartLabel = `${monthNum}月`;
        }
        const day = dayMap.get(date) ?? emptyStudyDay(date);
        cellMap.set(date, day);
        cells.push({
          x: HEAT_LEFT + w * HEAT_STEP,
          y: HEAT_TOP + d * HEAT_STEP,
          day,
        });
      }

      if (monthStartLabel) {
        rawMonthCandidates.push({
          x: HEAT_LEFT + w * HEAT_STEP,
          label: monthStartLabel,
          isStart: false,
        });
      } else if (w === 0 && firstDateInWeek) {
        const monthNum = Number(firstDateInWeek.slice(5, 7));
        rawMonthCandidates.push({
          x: HEAT_LEFT,
          label: `${monthNum}月`,
          isStart: true,
        });
      }
    }

    const monthLabels: Array<{ x: number; label: string }> = [];
    let lastX = -Infinity;
    for (let i = 0; i < rawMonthCandidates.length; i++) {
      const cand = rawMonthCandidates[i];
      if (cand.isStart && i + 1 < rawMonthCandidates.length) {
        if (rawMonthCandidates[i + 1].x - cand.x < MIN_MONTH_LABEL_GAP) {
          continue;
        }
      }
      if (cand.x - lastX < MIN_MONTH_LABEL_GAP) continue;
      monthLabels.push({ x: cand.x, label: cand.label });
      lastX = cand.x;
    }

    return { cells, monthLabels, cellMap };
  }, [statsQuery.data?.days, todayKey]);

  const activeHeatDate =
    selectedHeatDate && heatmap.cellMap.has(selectedHeatDate)
      ? selectedHeatDate
      : todayKey;
  const activeHeatCell = activeHeatDate
    ? heatmap.cells.find((c) => c.day.date === activeHeatDate) ?? null
    : null;
  const activeHeatDay = activeHeatCell?.day ?? null;

  const visibleDays = useMemo(() => {
    const allDays = statsQuery.data?.days ?? [];
    if (chartRange !== "all") {
      return allDays.slice(-chartRange);
    }
    const firstDate = statsQuery.data?.firstStudyDate;
    if (!firstDate) return [];
    const startIdx = allDays.findIndex((d) => d.date >= firstDate);
    return startIdx >= 0 ? allDays.slice(startIdx) : allDays;
  }, [statsQuery.data?.days, statsQuery.data?.firstStudyDate, chartRange]);

  const activeChartIndex = useMemo(() => {
    if (visibleDays.length === 0) return -1;
    if (selectedChartDate) {
      const found = visibleDays.findIndex((d) => d.date === selectedChartDate);
      if (found >= 0) return found;
    }
    return visibleDays.length - 1;
  }, [visibleDays, selectedChartDate]);

  const activeChartDay =
    activeChartIndex >= 0 ? visibleDays[activeChartIndex] : null;

  const chartScale = useMemo(() => {
    const len = visibleDays.length;
    if (len === 0) {
      return {
        yMin: 0,
        yMax: 2,
        yTopLabel: "2",
        yMidLabel: "1",
        yBottomLabel: "0",
        firstCum: 0,
        startBaseCum: 0,
        lastCum: 0,
        netGain: 0,
        rangeTotalDurationSec: 0,
        linePath: "",
        areaPath: "",
        activePoint: null as { xPct: number; yPct: number } | null,
      };
    }

    const firstCum = safeNonNegative(visibleDays[0].cumulativeCount);
    const lastCum = safeNonNegative(visibleDays[len - 1].cumulativeCount);
    const startBaseCum = Math.max(
      0,
      firstCum - safeNonNegative(visibleDays[0].newCount),
    );
    const netGain = Math.max(0, lastCum - startBaseCum);
    const rangeTotalDurationSec = visibleDays.reduce(
      (sum, d) => sum + safeNonNegative(d.durationSec),
      0,
    );

    if (chartMetric === "daily") {
      const rawMax = Math.max(
        0,
        ...visibleDays.map((d) =>
          Math.max(
            safeNonNegative(d.count),
            safeNonNegative(d.newCount) + safeNonNegative(d.reviewCount),
          ),
        ),
      );
      const yMax = rawMax > 0 ? Math.max(2, Math.ceil(rawMax / 2) * 2) : 2;
      return {
        yMin: 0,
        yMax,
        yTopLabel: String(yMax),
        yMidLabel: String(yMax / 2),
        yBottomLabel: "0",
        firstCum,
        startBaseCum,
        lastCum,
        netGain,
        rangeTotalDurationSec,
        linePath: "",
        areaPath: "",
        activePoint: null,
      };
    }

    if (chartMetric === "duration") {
      const rawMaxMin = Math.max(
        0,
        ...visibleDays.map((d) => safeNonNegative(d.durationSec) / 60),
      );
      const yMax =
        rawMaxMin > 0 ? Math.max(2, Math.ceil(rawMaxMin / 2) * 2) : 2;
      return {
        yMin: 0,
        yMax,
        yTopLabel: `${yMax}分`,
        yMidLabel: `${yMax / 2}分`,
        yBottomLabel: "0",
        firstCum,
        startBaseCum,
        lastCum,
        netGain,
        rangeTotalDurationSec,
        linePath: "",
        areaPath: "",
        activePoint: null,
      };
    }

    const values = visibleDays.map((d) => safeNonNegative(d.cumulativeCount));
    const rawMin = Math.min(...values);
    const rawMax = Math.max(...values);
    let yMin: number;
    let yMax: number;
    if (rawMax === rawMin) {
      if (rawMax === 0) {
        yMin = 0;
        yMax = 10;
      } else {
        const pad = Math.max(2, Math.ceil(rawMax * 0.05));
        yMin = Math.max(0, rawMin - pad);
        yMax = rawMax + pad;
      }
    } else {
      const span = rawMax - rawMin;
      const pad = Math.max(1, Math.ceil(span * 0.12));
      yMin = Math.max(0, Math.floor(rawMin - pad));
      yMax = Math.ceil(rawMax + pad);
    }
    const ySpan = Math.max(1, yMax - yMin);

    const points = values.map((val, i) => {
      const x = len === 1 ? 50 : (i / (len - 1)) * 100;
      const y = 100 - ((val - yMin) / ySpan) * 100;
      return { x, y };
    });

    const linePath = points
      .map(
        (p, i) =>
          `${i === 0 ? "M" : "L"} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`,
      )
      .join(" ");
    const firstP = points[0];
    const lastP = points[points.length - 1];
    const areaPath =
      len === 1
        ? ""
        : `${linePath} L ${lastP.x.toFixed(2)} 100 L ${firstP.x.toFixed(2)} 100 Z`;
    const activePoint =
      activeChartIndex >= 0 && points[activeChartIndex]
        ? {
            xPct: points[activeChartIndex].x,
            yPct: points[activeChartIndex].y,
          }
        : null;

    return {
      yMin,
      yMax,
      yTopLabel: String(yMax),
      yMidLabel: String(Math.round((yMin + yMax) / 2)),
      yBottomLabel: String(yMin),
      firstCum,
      startBaseCum,
      lastCum,
      netGain,
      rangeTotalDurationSec,
      linePath,
      areaPath,
      activePoint,
    };
  }, [visibleDays, chartMetric, activeChartIndex]);

  if (!open) return null;

  const stats = statsQuery.data;
  const isLoading = !stats && !statsQuery.isError;
  const placeholder = statsQuery.isError ? "—" : "加载中";

  const todayDone = safeNonNegative(stats?.todayDone);
  const todayNew = safeNonNegative(stats?.todayNew);
  const todayReview = safeNonNegative(stats?.todayReview);
  const todayDurationSec = safeNonNegative(stats?.todayDurationSec);
  const dueNow = safeNonNegative(stats?.dueNow);
  const activeReview = safeNonNegative(stats?.activeReview);
  const totalStudyDays = safeNonNegative(stats?.totalStudyDays);
  const streakDays = safeNonNegative(stats?.streakDays);
  const totalStudied = safeNonNegative(stats?.totalStudied);
  const totalDone = safeNonNegative(stats?.totalDone);
  const totalReviewActions = safeNonNegative(stats?.totalReviewActions);
  const totalDurationSec = safeNonNegative(stats?.totalDurationSec);

  const metrics: Array<{
    label: string;
    value: string;
    sub: string;
    accent?: boolean;
  }> = [
    {
      label: "今日已背",
      value: stats ? `${todayDone} 词` : placeholder,
      sub: stats ? `新学 ${todayNew} · 复习 ${todayReview}` : " ",
    },
    {
      label: "今日专注",
      value: stats ? formatDurationCompact(todayDurationSec) : placeholder,
      sub:
        stats && todayDone > 0 && todayDurationSec > 0
          ? `约 ${Math.round(todayDurationSec / todayDone)} 秒/词`
          : "活跃操作计时",
    },
    {
      label: "今日待复习",
      value: stats ? `${dueNow} 词` : placeholder,
      sub: stats ? `复习队列 ${activeReview} 词` : " ",
      accent: Boolean(stats && dueNow > 0),
    },
    {
      label: "学习总天数",
      value: stats ? `${totalStudyDays} 天` : placeholder,
      sub: stats ? `连续 ${streakDays} 天` : " ",
    },
    {
      label: "全库已学",
      value: stats ? `${totalStudied} 词` : placeholder,
      sub: stats
        ? `已掌握 ${totalDone} · 复习 ${totalReviewActions} 次`
        : " ",
    },
    {
      label: "累计专注",
      value: stats ? formatDurationCompact(totalDurationSec) : placeholder,
      sub: "04:00 换日",
    },
  ];

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      const next: ModalTab = activeTab === "stats" ? "prefs" : "stats";
      setActiveTab(next);
      const targetId =
        next === "stats" ? "stats-tab-stats" : "stats-tab-prefs";
      document.getElementById(targetId)?.focus();
    }
  };

  const handleChartKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (visibleDays.length === 0) return;
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      const nextIdx = Math.max(0, activeChartIndex - 1);
      setSelectedChartDate(visibleDays[nextIdx].date);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      const nextIdx = Math.min(visibleDays.length - 1, activeChartIndex + 1);
      setSelectedChartDate(visibleDays[nextIdx].date);
    } else if (e.key === "Home") {
      e.preventDefault();
      setSelectedChartDate(visibleDays[0].date);
    } else if (e.key === "End") {
      e.preventDefault();
      setSelectedChartDate(visibleDays[visibleDays.length - 1].date);
    }
  };

  const selectChartDateFromClientX = (
    svgEl: SVGSVGElement,
    clientX: number,
  ) => {
    if (visibleDays.length === 0) return;
    const rect = svgEl.getBoundingClientRect();
    if (rect.width <= 0) return;
    const norm = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const idx =
      chartMetric === "cumulative"
        ? visibleDays.length === 1
          ? 0
          : Math.round(norm * (visibleDays.length - 1))
        : Math.min(
            visibleDays.length - 1,
            Math.floor(norm * visibleDays.length),
          );
    setSelectedChartDate(visibleDays[idx].date);
  };

  const handleHeatCellKeyDown = (
    e: React.KeyboardEvent<SVGRectElement>,
    idx: number,
    date: string,
  ) => {
    const cells = heatmap.cells;
    if (cells.length === 0) return;
    let targetIdx: number | null = null;
    if (e.key === "ArrowLeft") targetIdx = idx - 1;
    else if (e.key === "ArrowRight") targetIdx = idx + 1;
    else if (e.key === "ArrowUp") targetIdx = idx - 7;
    else if (e.key === "ArrowDown") targetIdx = idx + 7;
    else if (e.key === "Home") targetIdx = 0;
    else if (e.key === "End") targetIdx = cells.length - 1;
    else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setSelectedHeatDate(date);
      return;
    } else {
      return;
    }

    e.preventDefault();
    if (targetIdx < 0 || targetIdx >= cells.length) return;
    const nextDate = cells[targetIdx].day.date;
    setSelectedHeatDate(nextDate);
    heatCellRefs.current.get(nextDate)?.focus();
  };

  const rovingHeatDate =
    activeHeatCell?.day.date ??
    heatmap.cells[heatmap.cells.length - 1]?.day.date ??
    "";

  const dayCount = visibleDays.length;
  const midIdx = dayCount >= 3 ? Math.floor((dayCount - 1) / 2) : -1;
  const slotW = dayCount > 0 ? 100 / dayCount : 100;
  const barW =
    dayCount <= 14
      ? Math.min(8, slotW * 0.56)
      : dayCount <= 30
        ? slotW * 0.62
        : dayCount <= 90
          ? Math.max(0.45, slotW * 0.72)
          : Math.max(0.18, slotW * 0.76);
  const showFullYearDate =
    chartRange === "all" ||
    (dayCount >= 2 &&
      visibleDays[0].date.slice(0, 4) !==
        visibleDays[dayCount - 1].date.slice(0, 4));
  const formatTrendDate = (dateKey: string) =>
    showFullYearDate ? dateKey : formatMonthDay(dateKey);

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center pt-[max(0.75rem,env(safe-area-inset-top))] pr-[max(0.75rem,env(safe-area-inset-right))] pb-[max(0.75rem,env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left))] sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="学习统计与偏好"
    >
      <div
        className="absolute inset-0"
        style={{ backgroundColor: "var(--scrim)" }}
        onClick={() => setOpen(false)}
      />
      <div
        ref={dialogRef}
        className="relative z-10 flex max-h-full w-full max-w-[620px] flex-col overflow-hidden rounded-xl border"
        style={{
          backgroundColor: "var(--surface)",
          borderColor: "var(--border-strong)",
          boxShadow: "var(--shadow-overlay)",
        }}
      >
        <div
          className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2.5 border-b px-4 py-3 sm:px-6 sm:py-3.5"
          style={{ borderColor: "var(--border)" }}
        >
          <h2 className="shrink-0 text-[18px] font-semibold tracking-[-0.015em]">
            学习统计与偏好
          </h2>

          <div
            className="wf-segmented order-3 w-full sm:order-2 sm:w-auto"
            role="tablist"
            aria-label="统计与偏好页签"
          >
            {(
              [
                ["stats", "学习统计", "stats-tab-stats", "stats-panel-stats"],
                [
                  "prefs",
                  "偏好与快捷键",
                  "stats-tab-prefs",
                  "stats-panel-prefs",
                ],
              ] as const
            ).map(([val, label, id, controls]) => (
              <button
                key={val}
                id={id}
                type="button"
                role="tab"
                className="flex-1 sm:flex-initial"
                aria-selected={activeTab === val}
                aria-controls={controls}
                tabIndex={activeTab === val ? 0 : -1}
                onKeyDown={handleTabKeyDown}
                onClick={() => setActiveTab(val)}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            className="wf-icon-btn order-2 sm:order-3"
            aria-label="关闭弹窗"
            onClick={() => setOpen(false)}
          >
            <X size={18} strokeWidth={1.7} />
          </button>
        </div>

        <div className="wf-scroll min-h-0 flex-1 px-4 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-6 sm:pt-5 sm:pb-6">
          {activeTab === "stats" ? (
            <div
              id="stats-panel-stats"
              role="tabpanel"
              aria-labelledby="stats-tab-stats"
              className="space-y-6"
            >
              {statsQuery.isError ? (
                <div
                  className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-[13px]"
                  style={{
                    borderColor: "var(--border-strong)",
                    color: "var(--danger)",
                  }}
                >
                  <span>学习统计加载失败，请检查网络后重试</span>
                  <button
                    type="button"
                    className="wf-btn h-7 px-2.5 text-[12px]"
                    onClick={() => void statsQuery.refetch()}
                  >
                    重试
                  </button>
                </div>
              ) : null}

              <dl
                className="m-0 grid grid-cols-2 gap-px border-y sm:grid-cols-3"
                style={{
                  backgroundColor: "var(--border)",
                  borderColor: "var(--border)",
                }}
              >
                {metrics.map((m) => (
                  <div
                    key={m.label}
                    className="flex min-w-0 flex-col gap-0.5 px-3 py-2.5 sm:px-3.5 sm:py-3"
                    style={{ backgroundColor: "var(--surface)" }}
                  >
                    <dt
                      className="text-[12px]"
                      style={{ color: "var(--muted)" }}
                    >
                      {m.label}
                    </dt>
                    <dd
                      className={`wf-tabular m-0 leading-tight font-semibold tracking-[-0.015em] ${
                        isLoading ? "text-[14px]" : "text-[18px]"
                      }`}
                      style={{
                        color: m.accent
                          ? "var(--accent)"
                          : isLoading
                            ? "var(--muted)"
                            : "var(--fg)",
                      }}
                    >
                      {m.value}
                    </dd>
                    <dd
                      className="wf-tabular m-0 min-h-[18px] truncate text-[12px] leading-snug"
                      style={{ color: "var(--muted)" }}
                    >
                      {m.sub}
                    </dd>
                  </div>
                ))}
              </dl>

              <section aria-label="近半年学习热力图">
                <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-[13px]">
                  <span className="font-medium" style={{ color: "var(--fg)" }}>
                    近半年学习热力图
                  </span>
                  <span
                    className="wf-tabular text-[12px]"
                    style={{ color: "var(--muted)" }}
                    aria-live="polite"
                  >
                    {activeHeatDay
                      ? `${formatMonthDay(activeHeatDay.date)}：已背 ${activeHeatDay.count} 词（新学 ${activeHeatDay.newCount} · 复习 ${activeHeatDay.reviewCount}）${activeHeatDay.durationSec > 0 ? ` · ${formatDurationHeat(activeHeatDay.durationSec)}` : ""}`
                      : "东八区 04:00 换日"}
                  </span>
                </div>

                <div
                  ref={heatScrollRef}
                  className="wf-no-scrollbar overflow-x-auto pb-1"
                >
                  <svg
                    viewBox={`0 0 ${HEAT_SVG_W} ${HEAT_SVG_H}`}
                    className="block h-auto w-full min-w-[468px]"
                    role="group"
                    aria-label="近半年 26 周学习热力图"
                  >
                    {heatmap.monthLabels.map((m) => (
                      <text
                        key={`${m.label}-${m.x}`}
                        x={m.x}
                        y={11}
                        fontSize={10.5}
                        fill="var(--muted)"
                      >
                        {m.label}
                      </text>
                    ))}
                    {WEEKDAY_LABELS.map((w) => (
                      <text
                        key={w.label}
                        x={15}
                        y={HEAT_TOP + w.row * HEAT_STEP + HEAT_CELL - 3}
                        fontSize={10.5}
                        textAnchor="end"
                        fill="var(--muted)"
                      >
                        {w.label}
                      </text>
                    ))}
                    {heatmap.cells.map((c, idx) => (
                      <rect
                        key={c.day.date}
                        ref={(el) => {
                          if (el) heatCellRefs.current.set(c.day.date, el);
                          else heatCellRefs.current.delete(c.day.date);
                        }}
                        x={c.x}
                        y={c.y}
                        width={HEAT_CELL}
                        height={HEAT_CELL}
                        rx={2.5}
                        fill={heatColor(c.day.count)}
                        tabIndex={c.day.date === rovingHeatDate ? 0 : -1}
                        role="button"
                        aria-label={`${c.day.date}：已背 ${c.day.count} 词（新学 ${c.day.newCount} · 复习 ${c.day.reviewCount}）`}
                        className="cursor-pointer outline-none"
                        onMouseEnter={() => setSelectedHeatDate(c.day.date)}
                        onClick={() => setSelectedHeatDate(c.day.date)}
                        onFocus={() => setSelectedHeatDate(c.day.date)}
                        onKeyDown={(e) =>
                          handleHeatCellKeyDown(e, idx, c.day.date)
                        }
                      >
                        <title>
                          {`${c.day.date}：已背 ${c.day.count} 词（新学 ${c.day.newCount} · 复习 ${c.day.reviewCount}）`}
                        </title>
                      </rect>
                    ))}
                    {activeHeatCell ? (
                      <rect
                        x={activeHeatCell.x - 0.5}
                        y={activeHeatCell.y - 0.5}
                        width={HEAT_CELL + 1}
                        height={HEAT_CELL + 1}
                        rx={3}
                        fill="none"
                        stroke="var(--fg)"
                        strokeWidth={1.75}
                        pointerEvents="none"
                      />
                    ) : null}
                  </svg>
                </div>

                <div
                  className="mt-1.5 flex items-center justify-end gap-1.5 text-[12px]"
                  style={{ color: "var(--muted)" }}
                  aria-label="热力图颜色图例"
                >
                  <span>少</span>
                  {HEAT_LEGEND_LEVELS.map((lvl) => (
                    <span
                      key={lvl}
                      className="inline-block h-[11px] w-[11px] rounded-[2px]"
                      style={{ backgroundColor: `var(--heat-${lvl})` }}
                      aria-hidden="true"
                    />
                  ))}
                  <span>多</span>
                </div>
              </section>

              <section
                className="border-t pt-5"
                style={{ borderColor: "var(--border)" }}
                aria-label="学习趋势图"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div
                    className="wf-segmented"
                    role="group"
                    aria-label="趋势图类型"
                  >
                    {(
                      [
                        ["cumulative", "累计曲线"],
                        ["daily", "每日背词"],
                        ["duration", "每日时长"],
                      ] as const
                    ).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        className="px-2 sm:px-2.5"
                        aria-pressed={chartMetric === val}
                        onClick={() => setChartMetric(val)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div
                    className="wf-segmented"
                    role="group"
                    aria-label="趋势图范围"
                  >
                    {([14, 30, 90, "all"] as const).map((range) => (
                      <button
                        key={range}
                        type="button"
                        className="wf-tabular px-2 sm:px-2.5"
                        aria-pressed={chartRange === range}
                        title={
                          range === "all"
                            ? stats?.firstStudyDate
                              ? `自首条学习记录日 ${stats.firstStudyDate} 起算`
                              : "自首次背词当日起自动累计"
                            : undefined
                        }
                        onClick={() => setChartRange(range)}
                      >
                        {range === "all" ? "全部" : `${range}天`}
                      </button>
                    ))}
                  </div>
                </div>

                <div
                  className="mt-3 flex min-h-[20px] flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[12px]"
                  style={{ color: "var(--muted)" }}
                  aria-live="polite"
                >
                  {activeChartDay ? (
                    chartMetric === "daily" ? (
                      <>
                        <span className="wf-tabular">
                          {formatTrendDate(activeChartDay.date)}：已背{" "}
                          <strong
                            className="font-semibold"
                            style={{ color: "var(--fg)" }}
                          >
                            {activeChartDay.count}
                          </strong>{" "}
                          词（新学 {activeChartDay.newCount} · 复习{" "}
                          {activeChartDay.reviewCount}）
                        </span>
                        <span className="inline-flex items-center gap-3">
                          <span className="inline-flex items-center gap-1">
                            <span
                              className="inline-block h-2.5 w-2.5 rounded-[2px]"
                              style={{ backgroundColor: "var(--accent)" }}
                              aria-hidden="true"
                            />
                            新学
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <span
                              className="inline-block h-2.5 w-2.5 rounded-[2px]"
                              style={{ backgroundColor: "var(--chart-review)" }}
                              aria-hidden="true"
                            />
                            复习
                          </span>
                        </span>
                      </>
                    ) : chartMetric === "cumulative" ? (
                      <>
                        <span className="wf-tabular">
                          {formatTrendDate(activeChartDay.date)}：累计{" "}
                          <strong
                            className="font-semibold"
                            style={{ color: "var(--fg)" }}
                          >
                            {activeChartDay.cumulativeCount}
                          </strong>{" "}
                          词
                        </span>
                        <span className="wf-tabular">
                          {chartScale.startBaseCum} → {chartScale.lastCum}{" "}
                          词（净增 +{chartScale.netGain} 词）
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="wf-tabular">
                          {formatTrendDate(activeChartDay.date)}：专注{" "}
                          <strong
                            className="font-semibold"
                            style={{ color: "var(--fg)" }}
                          >
                            {formatDurationExact(activeChartDay.durationSec)}
                          </strong>
                        </span>
                        <span className="wf-tabular">
                          区间合计{" "}
                          {formatDurationCompact(
                            chartScale.rangeTotalDurationSec,
                          )}
                        </span>
                      </>
                    )
                  ) : (
                    <span>
                      {statsQuery.isError
                        ? "趋势图暂不可用"
                        : stats
                          ? "尚无学习记录，首次背词当日起自动作为第 1 天累计"
                          : "加载中"}
                    </span>
                  )}
                </div>

                {statsQuery.isError ? (
                  <div
                    className="mt-2 flex h-[156px] items-center justify-center rounded-lg border-y text-[13px]"
                    style={{
                      borderColor: "var(--border)",
                      color: "var(--muted)",
                    }}
                  >
                    暂无法加载趋势数据
                  </div>
                ) : !stats ? (
                  <div
                    className="mt-2 flex h-[156px] items-center justify-center border-y text-[13px]"
                    style={{
                      borderColor: "var(--border)",
                      color: "var(--muted)",
                    }}
                  >
                    加载中
                  </div>
                ) : visibleDays.length === 0 ? (
                  <div
                    className="mt-2 flex h-[156px] items-center justify-center border-y text-[13px]"
                    style={{
                      borderColor: "var(--border)",
                      color: "var(--muted)",
                    }}
                  >
                    暂无学习记录
                  </div>
                ) : (
                  <div className="mt-3">
                    <div className="flex gap-2 pt-1.5">
                      <div
                        className="wf-tabular relative h-[132px] w-10 shrink-0 text-right text-[11px]"
                        style={{ color: "var(--muted)" }}
                        aria-hidden="true"
                      >
                        <span className="absolute top-0 right-0 -translate-y-1/2 leading-none">
                          {chartScale.yTopLabel}
                        </span>
                        <span className="absolute top-1/2 right-0 -translate-y-1/2 leading-none">
                          {chartScale.yMidLabel}
                        </span>
                        <span className="absolute right-0 bottom-0 translate-y-1/2 leading-none">
                          {chartScale.yBottomLabel}
                        </span>
                      </div>

                      <div className="min-w-0 flex-1">
                        <div
                          className="relative h-[132px] w-full touch-pan-y rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--surface)]"
                          tabIndex={0}
                          role="group"
                          aria-label={`${
                            chartMetric === "daily"
                              ? "每日背词柱状图"
                              : chartMetric === "cumulative"
                                ? "累计已学曲线图"
                                : "每日专注时长柱状图"
                          }，左右方向键切换日期`}
                          onKeyDown={handleChartKeyDown}
                        >
                          <div
                            className="pointer-events-none absolute inset-x-0 top-0 border-t border-dashed"
                            style={{ borderColor: "var(--border)" }}
                            aria-hidden="true"
                          />
                          <div
                            className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed"
                            style={{ borderColor: "var(--border)" }}
                            aria-hidden="true"
                          />
                          <div
                            className="pointer-events-none absolute inset-x-0 bottom-0 border-t"
                            style={{ borderColor: "var(--border-strong)" }}
                            aria-hidden="true"
                          />

                          <svg
                            viewBox="0 0 100 100"
                            preserveAspectRatio="none"
                            className="relative z-10 block h-full w-full cursor-pointer"
                            aria-hidden="true"
                            onClick={(e) =>
                              selectChartDateFromClientX(
                                e.currentTarget,
                                e.clientX,
                              )
                            }
                            onPointerMove={(e) => {
                              if (e.pointerType !== "mouse") return;
                              selectChartDateFromClientX(
                                e.currentTarget,
                                e.clientX,
                              );
                            }}
                          >
                            {chartMetric !== "cumulative" &&
                            activeChartIndex >= 0 ? (
                              <rect
                                x={activeChartIndex * slotW}
                                y={0}
                                width={slotW}
                                height={100}
                                fill="var(--accent-soft)"
                              />
                            ) : null}

                            {chartMetric === "daily"
                              ? visibleDays.map((d, i) => {
                                  const newC = safeNonNegative(d.newCount);
                                  const revC = safeNonNegative(d.reviewCount);
                                  const newH = (newC / chartScale.yMax) * 100;
                                  const revH = (revC / chartScale.yMax) * 100;
                                  const bx = i * slotW + (slotW - barW) / 2;
                                  return (
                                    <g key={d.date}>
                                      {newH > 0 ? (
                                        <rect
                                          x={bx}
                                          y={100 - newH}
                                          width={barW}
                                          height={newH}
                                          fill="var(--accent)"
                                        />
                                      ) : null}
                                      {revH > 0 ? (
                                        <rect
                                          x={bx}
                                          y={100 - newH - revH}
                                          width={barW}
                                          height={revH}
                                          fill="var(--chart-review)"
                                        />
                                      ) : null}
                                    </g>
                                  );
                                })
                              : chartMetric === "duration"
                                ? visibleDays.map((d, i) => {
                                    const mins =
                                      safeNonNegative(d.durationSec) / 60;
                                    const h = (mins / chartScale.yMax) * 100;
                                    const bx = i * slotW + (slotW - barW) / 2;
                                    return h > 0 ? (
                                      <rect
                                        key={d.date}
                                        x={bx}
                                        y={100 - h}
                                        width={barW}
                                        height={h}
                                        fill="var(--accent)"
                                      />
                                    ) : null;
                                  })
                                : (
                                    <>
                                      {chartScale.areaPath ? (
                                        <path
                                          d={chartScale.areaPath}
                                          fill="var(--accent-soft)"
                                        />
                                      ) : null}
                                      {chartScale.linePath ? (
                                        <path
                                          d={chartScale.linePath}
                                          fill="none"
                                          stroke="var(--accent)"
                                          strokeWidth={2}
                                          strokeLinejoin="round"
                                          strokeLinecap="round"
                                          vectorEffect="non-scaling-stroke"
                                        />
                                      ) : null}
                                    </>
                                  )}
                          </svg>

                          {chartMetric === "cumulative" &&
                          chartScale.activePoint ? (
                            <>
                              <div
                                className="pointer-events-none absolute top-0 bottom-0 z-10 w-px"
                                style={{
                                  left: `${chartScale.activePoint.xPct}%`,
                                  backgroundColor: "var(--border-strong)",
                                }}
                                aria-hidden="true"
                              />
                              <div
                                className="pointer-events-none absolute z-20 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[1.5px]"
                                style={{
                                  left: `${chartScale.activePoint.xPct}%`,
                                  top: `${chartScale.activePoint.yPct}%`,
                                  backgroundColor: "var(--accent)",
                                  borderColor: "var(--surface)",
                                }}
                                aria-hidden="true"
                              />
                            </>
                          ) : null}
                        </div>

                        <div
                          className="wf-tabular mt-2 flex items-center justify-between text-[11px]"
                          style={{ color: "var(--muted)" }}
                          aria-hidden="true"
                        >
                          <span>{formatTrendDate(visibleDays[0].date)}</span>
                          {midIdx > 0 && midIdx < visibleDays.length - 1 ? (
                            <span>
                              {formatTrendDate(visibleDays[midIdx].date)}
                            </span>
                          ) : null}
                          {visibleDays.length >= 2 ? (
                            <span>
                              {formatTrendDate(
                                visibleDays[visibleDays.length - 1].date,
                              )}
                            </span>
                          ) : null}
                        </div>
                        {chartRange === "all" ? (
                          <div
                            className="wf-tabular mt-1.5 text-[11px]"
                            style={{ color: "var(--muted)" }}
                          >
                            统计起点：首条学习记录日 {visibleDays[0].date}（共{" "}
                            {visibleDays.length} 天 · 东八区 04:00 换日）
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </div>
                )}
              </section>
            </div>
          ) : (
            <div
              id="stats-panel-prefs"
              role="tabpanel"
              aria-labelledby="stats-tab-prefs"
            >
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-[15px]">外观主题</span>
                  <div
                    className="wf-segmented"
                    role="group"
                    aria-label="外观主题"
                  >
                    {(
                      [
                        ["system", "跟随系统"],
                        ["light", "浅色"],
                        ["dark", "深色"],
                      ] as const
                    ).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        aria-pressed={themeMode === val}
                        onClick={() => setThemeMode(val)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-[15px]">切词自动播音</span>
                  <div
                    className="wf-segmented"
                    role="group"
                    aria-label="切词自动播音"
                  >
                    {(
                      [
                        ["off", "关闭"],
                        ["uk", "英音"],
                        ["us", "美音"],
                      ] as const
                    ).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        aria-pressed={autoPlay === val}
                        onClick={() => setAutoPlay(val)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div
                className="mt-5 border-t pt-5"
                style={{ borderColor: "var(--border)" }}
              >
                <div
                  className="mb-2.5 text-[13px] font-medium"
                  style={{ color: "var(--fg)" }}
                >
                  键盘快捷键
                </div>
                <div className="grid grid-cols-1 gap-x-6 gap-y-2 text-[13px] sm:grid-cols-2">
                  {SHORTCUTS.map((s) => (
                    <div
                      key={s.keys}
                      className="flex items-center justify-between gap-2"
                    >
                      <span style={{ color: "var(--muted)" }}>{s.desc}</span>
                      <kbd className="wf-kbd">{s.keys}</kbd>
                    </div>
                  ))}
                </div>
              </div>

              <div
                className="mt-5 space-y-2 border-t pt-4 text-[13px]"
                style={{ borderColor: "var(--border)", color: "var(--muted)" }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>单用户无服务器版 · Cloudflare Workers + D1</span>
                  <a
                    href="https://github.com/guoyingwei6/remix-words-funny/tree/serverless"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 hover:underline"
                    style={{ color: "var(--fg)" }}
                  >
                    <span>源码</span>
                    <ExternalLink
                      size={13}
                      strokeWidth={1.7}
                      aria-hidden="true"
                    />
                  </a>
                </div>
                <p className="m-0 leading-relaxed">
                  插画与精选例句朗读源自{" "}
                  <a
                    href="https://github.com/designfuchen/word-atlas"
                    target="_blank"
                    rel="noreferrer"
                    className="hover:underline"
                    style={{ color: "var(--fg)" }}
                  >
                    Word Atlas contributors
                  </a>
                  {" ("}
                  <a
                    href="https://creativecommons.org/licenses/by/4.0/"
                    target="_blank"
                    rel="noreferrer"
                    className="hover:underline"
                    style={{ color: "var(--fg)" }}
                  >
                    CC BY 4.0
                  </a>
                  {")"}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
