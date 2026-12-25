import { Check, RotateCw } from "lucide-react";
import { memo, useEffect, useRef } from "react";
import { formatMemoryRowBadge } from "~/common/fsrs";
import type { FsrsGrade, IWordRow } from "~/common/types";

export const WordListRow = memo(function WordListRow({
  item,
  selected,
  hideMeaning,
  revealed,
  showBookName,
  nowMs,
  onSelect,
  onPrefetch,
  onReview,
  onToggleDone,
  onReveal,
}: {
  item: IWordRow;
  selected: boolean;
  hideMeaning: boolean;
  revealed: boolean;
  showBookName?: boolean;
  nowMs?: number;
  onSelect: (item: IWordRow) => void;
  onPrefetch: (slug: string) => void;
  onReview: (item: IWordRow, grade: FsrsGrade) => void;
  onToggleDone: (item: IWordRow) => void;
  onReveal: (slug: string) => void;
}) {
  const hoverTimer = useRef<number | null>(null);
  const phonetic = item.ukPronounce || item.usPronounce;
  const isMasked = hideMeaning && !revealed;
  const memoryBadge =
    item.memoryStatus === "review"
      ? formatMemoryRowBadge(item.memoryStatus, item.dueAt, nowMs)
      : "";
  const isDueNow = memoryBadge === "待复习";

  useEffect(() => {
    return () => {
      if (hoverTimer.current) {
        window.clearTimeout(hoverTimer.current);
      }
    };
  }, []);

  const wordHeader = (
    <span className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
      <span
        className="wf-serif text-[18px] leading-snug font-bold tracking-[-0.01em]"
        style={{ color: selected ? "var(--accent)" : "var(--fg)" }}
      >
        {item.word}
      </span>
      {phonetic ? (
        <span className="text-[13px]" style={{ color: "var(--muted)" }}>
          /{phonetic}/
        </span>
      ) : null}
      {memoryBadge ? (
        <span
          className="wf-tabular text-[13px]"
          style={{ color: isDueNow ? "var(--accent)" : "var(--muted)" }}
        >
          {memoryBadge}
        </span>
      ) : null}
      {showBookName && item.bookName ? (
        <span className="text-[13px]" style={{ color: "var(--muted)" }}>
          {item.bookName}
        </span>
      ) : null}
    </span>
  );

  const reviewGrade: FsrsGrade =
    item.memoryStatus === "review" ? "good" : "hard";
  const reviewLabel =
    item.memoryStatus === "review"
      ? `记一次复习 ${item.word}`
      : item.memoryStatus === "mastered"
        ? `重回复习 ${item.word}`
        : `加入复习 ${item.word}`;
  const reviewTitle =
    item.memoryStatus === "review"
      ? "记一次复习"
      : item.memoryStatus === "mastered"
        ? "重回复习"
        : "加入复习";

  return (
    <div
      className={`wf-word-row wf-row-interactive flex items-center gap-3 border-b px-4 py-2.5 ${selected ? "wf-row-selected" : ""}`}
      style={{ borderColor: "var(--border)" }}
      onMouseEnter={() => {
        if (hoverTimer.current) window.clearTimeout(hoverTimer.current);
        hoverTimer.current = window.setTimeout(() => onPrefetch(item.slug), 80);
      }}
      onMouseLeave={() => {
        if (hoverTimer.current) {
          window.clearTimeout(hoverTimer.current);
          hoverTimer.current = null;
        }
      }}
    >
      <div className="min-w-0 flex-1">
        {isMasked && item.transPreview ? (
          <>
            <button
              type="button"
              aria-pressed={selected}
              onClick={() => onSelect(item)}
              className="block w-full cursor-pointer border-0 bg-transparent p-0 text-left"
            >
              {wordHeader}
            </button>
            <div className="mt-0.5 truncate text-[13px] leading-snug">
              <button
                type="button"
                aria-label={`揭晓 ${item.word} 的释义`}
                onClick={() => onReveal(item.slug)}
                className="wf-mask cursor-pointer border-0 p-0 text-left text-[13px]"
              >
                {item.transPreview}
              </button>
            </div>
          </>
        ) : (
          <button
            type="button"
            aria-pressed={selected}
            onClick={() => onSelect(item)}
            className="block w-full cursor-pointer border-0 bg-transparent p-0 text-left"
          >
            {wordHeader}
            {item.transPreview ? (
              <span className="mt-0.5 block truncate text-[13px] leading-snug">
                <span
                  className={hideMeaning ? "wf-mask wf-mask-revealed" : ""}
                  style={{ color: "var(--muted)" }}
                >
                  {item.transPreview}
                </span>
              </span>
            ) : null}
          </button>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          aria-label={reviewLabel}
          title={reviewTitle}
          onClick={(e) => {
            e.stopPropagation();
            onReview(item, reviewGrade);
          }}
          className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border transition-[background-color,border-color,color] duration-150 ease-[var(--ease-out)]"
          style={{
            backgroundColor: isDueNow ? "var(--accent-soft)" : "transparent",
            borderColor: isDueNow ? "var(--accent)" : "var(--border-strong)",
            color: isDueNow ? "var(--accent)" : "var(--muted)",
          }}
        >
          <RotateCw size={14} strokeWidth={1.8} aria-hidden="true" />
        </button>

        <button
          type="button"
          aria-label={
            item.isDone ? `取消掌握 ${item.word}` : `直接掌握 ${item.word}`
          }
          title={item.isDone ? "取消掌握" : "直接掌握"}
          aria-pressed={item.isDone}
          onClick={(e) => {
            e.stopPropagation();
            onToggleDone(item);
          }}
          className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border transition-[background-color,border-color,color] duration-150 ease-[var(--ease-out)]"
          style={{
            backgroundColor: item.isDone ? "var(--accent)" : "transparent",
            borderColor: item.isDone ? "var(--accent)" : "var(--border-strong)",
            color: item.isDone ? "var(--accent-fg)" : "var(--muted)",
          }}
        >
          <Check
            size={15}
            strokeWidth={item.isDone ? 2.4 : 1.7}
            aria-hidden="true"
          />
        </button>
      </div>
    </div>
  );
});
