import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAtom } from "jotai";
import { ExternalLink, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { isStatsModalOpenAtom } from "~/common/store";
import { trpcClient } from "~/common/trpc";
import type { AutoPlayMode } from "~/common/types";
import type { AppTheme } from "~/hooks/useAppTheme";

const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;

function formatShanghaiDate(ms: number): string {
  return new Date(ms + SHANGHAI_OFFSET_MS).toISOString().slice(0, 10);
}

function heatColor(count: number): string {
  if (count <= 0) return "var(--heat-0)";
  if (count <= 5) return "var(--heat-1)";
  if (count <= 15) return "var(--heat-2)";
  if (count <= 30) return "var(--heat-3)";
  return "var(--heat-4)";
}

const SHORTCUTS = [
  { keys: "J / ↓", desc: "下一个单词" },
  { keys: "K / ↑", desc: "上一个单词" },
  { keys: "Space", desc: "播放发音 / 揭晓释义" },
  { keys: "A/S/D · 1/2/3", desc: "忘了 / 模糊 / 记得" },
  { keys: "F / 4 / M", desc: "直接掌握 / 取消" },
  { keys: "I", desc: "闪卡看图提示" },
  { keys: "H", desc: "切换列表释义遮罩" },
  { keys: "/", desc: "打开并聚焦搜索" },
];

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
  const lastOpenDateRef = useRef<string | null>(null);

  const statsQuery = useQuery(
    trpcClient.loader.getStudyStats.queryOptions(undefined, {
      enabled: open,
    }),
  );

  useEffect(() => {
    if (!open) return;
    const now = Date.now();
    setNowMs(now);
    const todayKey = formatShanghaiDate(now);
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
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, setOpen, queryClient]);

  const heatmap = useMemo(() => {
    const totalWeeks = 26;
    const width = totalWeeks * 14 - 3;
    const height = 7 * 14 - 3;
    if (nowMs <= 0) {
      return { cells: [], width, height };
    }
    const countMap = new Map<string, number>();
    for (const d of statsQuery.data?.days ?? []) {
      countMap.set(d.date, d.count);
    }
    const todayStart =
      Math.floor((nowMs + SHANGHAI_OFFSET_MS) / 86_400_000) * 86_400_000 -
      SHANGHAI_OFFSET_MS;
    const dow = new Date(todayStart + SHANGHAI_OFFSET_MS).getUTCDay();
    const startMs = todayStart - ((totalWeeks - 1) * 7 + dow) * 86_400_000;

    const cells: Array<{ x: number; y: number; date: string; count: number }> =
      [];
    for (let w = 0; w < totalWeeks; w++) {
      for (let d = 0; d < 7; d++) {
        const ms = startMs + (w * 7 + d) * 86_400_000;
        if (ms > todayStart) continue;
        const date = formatShanghaiDate(ms);
        cells.push({
          x: w * 14,
          y: d * 14,
          date,
          count: countMap.get(date) ?? 0,
        });
      }
    }
    return { cells, width, height };
  }, [statsQuery.data?.days, nowMs]);

  if (!open) return null;

  const formatMetric = (value: number | undefined, unit: string) => {
    if (statsQuery.isError) return "加载失败";
    if (!statsQuery.data) return "加载中";
    return `${value ?? 0} ${unit}`;
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4"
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
        className="wf-scroll relative z-10 max-h-[calc(100vh-32px)] w-full max-w-[560px] rounded-xl border p-6"
        style={{
          backgroundColor: "var(--surface)",
          borderColor: "var(--border-strong)",
          boxShadow: "var(--shadow-overlay)",
        }}
      >
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-[18px] font-semibold tracking-[-0.015em]">
            学习统计与偏好
          </h2>
          <button
            type="button"
            className="wf-icon-btn"
            aria-label="关闭弹窗"
            onClick={() => setOpen(false)}
          >
            <X size={18} strokeWidth={1.7} />
          </button>
        </div>

        <dl
          className="mt-5 divide-y border-y"
          style={{ borderColor: "var(--border)" }}
        >
          <div
            className="flex items-baseline justify-between gap-4 py-2.5 text-[15px]"
            style={{ borderColor: "var(--border)" }}
          >
            <dt style={{ color: "var(--muted)" }}>累计掌握</dt>
            <dd className="wf-tabular font-semibold" style={{ color: "var(--fg)" }}>
              {formatMetric(statsQuery.data?.totalDone, "词")}
            </dd>
          </div>
          <div
            className="flex items-baseline justify-between gap-4 py-2.5 text-[15px]"
            style={{ borderColor: "var(--border)" }}
          >
            <dt style={{ color: "var(--muted)" }}>今日已学</dt>
            <dd className="wf-tabular font-semibold" style={{ color: "var(--fg)" }}>
              {formatMetric(statsQuery.data?.todayDone, "词")}
            </dd>
          </div>
          <div
            className="flex items-baseline justify-between gap-4 py-2.5 text-[15px]"
            style={{ borderColor: "var(--border)" }}
          >
            <dt style={{ color: "var(--muted)" }}>今日待复习</dt>
            <dd
              className="wf-tabular font-semibold"
              style={{
                color:
                  (statsQuery.data?.dueNow ?? 0) > 0
                    ? "var(--accent)"
                    : "var(--fg)",
              }}
            >
              {formatMetric(statsQuery.data?.dueNow, "词")}
            </dd>
          </div>
          <div
            className="flex items-baseline justify-between gap-4 py-2.5 text-[15px]"
            style={{ borderColor: "var(--border)" }}
          >
            <dt style={{ color: "var(--muted)" }}>复习队列中</dt>
            <dd className="wf-tabular font-semibold" style={{ color: "var(--fg)" }}>
              {formatMetric(statsQuery.data?.activeReview, "词")}
            </dd>
          </div>
          <div
            className="flex items-baseline justify-between gap-4 py-2.5 text-[15px]"
            style={{ borderColor: "var(--border)" }}
          >
            <dt style={{ color: "var(--muted)" }}>连续学习</dt>
            <dd className="wf-tabular font-semibold" style={{ color: "var(--fg)" }}>
              {formatMetric(statsQuery.data?.streakDays, "天")}
            </dd>
          </div>
        </dl>

        <div className="mt-5">
          <div className="mb-2.5 flex items-center justify-between text-[13px]">
            <span className="font-medium" style={{ color: "var(--fg)" }}>
              近半年学习热力图
            </span>
            <span style={{ color: "var(--muted)" }}>东八区每日统计</span>
          </div>
          <div className="overflow-x-auto pb-1">
            <svg
              viewBox={`0 0 ${heatmap.width} ${heatmap.height}`}
              className="block h-[96px] w-auto min-w-[360px]"
              role="img"
              aria-label="近半年学习热力图"
            >
              {heatmap.cells.map((c) => (
                <rect
                  key={c.date}
                  x={c.x}
                  y={c.y}
                  width={11}
                  height={11}
                  rx={2}
                  fill={heatColor(c.count)}
                >
                  <title>{`${c.date}：${c.count} 词`}</title>
                </rect>
              ))}
            </svg>
          </div>
        </div>

        <div
          className="mt-5 space-y-3 border-t pt-5"
          style={{ borderColor: "var(--border)" }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-[15px]">外观主题</span>
            <div className="wf-segmented" role="group" aria-label="外观主题">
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
            <div className="wf-segmented" role="group" aria-label="切词自动播音">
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
              <div key={s.keys} className="flex items-center justify-between gap-2">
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
              <ExternalLink size={13} strokeWidth={1.7} aria-hidden="true" />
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
    </div>
  );
}
