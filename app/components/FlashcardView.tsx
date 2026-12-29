import { useSetAtom } from "jotai";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  Maximize2,
  Minimize2,
  Undo2,
  Volume2,
} from "lucide-react";
import { useEffect, useState } from "react";
import {
  playSentenceAudio,
  subscribeAudio,
  type Accent,
  type AudioState,
} from "~/common/audio";
import {
  formatMemoryRowBadge,
  previewFsrsIntervals,
} from "~/common/fsrs";
import { lightboxImageAtom } from "~/common/store";
import {
  ListTabType,
  type DueScope,
  type FsrsGrade,
  type IWordBundle,
  type IWordRow,
} from "~/common/types";
import { AudioControls } from "./AudioControls";
import { LinkWord } from "./LinkWord";

export function FlashcardView({
  item,
  bundle,
  isBundleLoading,
  isBundleError = false,
  nowMs,
  preferredAccent = "uk",
  onRetryBundle,
  index,
  total,
  displayPosition,
  displayTotal,
  listTab,
  dueScope,
  dueCount,
  totalDue,
  onSwitchToAllDue,
  isSearching,
  showBookName = false,
  isListFetching,
  isListError,
  onRetryList,
  hasNextPage = false,
  isFetchNextPageError = false,
  onRetryNextPage,
  revealed,
  onReveal,
  onPrev,
  onNext,
  onReview,
  onToggleDoneAndAdvance,
  canUndo = false,
  isUndoing = false,
  onUndo,
  isFocused = false,
  onToggleFocus,
}: {
  item: IWordRow | null;
  bundle: IWordBundle | null | undefined;
  isBundleLoading: boolean;
  isBundleError?: boolean;
  nowMs?: number;
  preferredAccent?: Accent;
  onRetryBundle?: () => void;
  index: number;
  total: number;
  displayPosition: number;
  displayTotal: number;
  listTab: ListTabType;
  dueScope: DueScope;
  dueCount: number;
  totalDue: number;
  onSwitchToAllDue: () => void;
  isSearching: boolean;
  showBookName?: boolean;
  isListFetching: boolean;
  isListError: boolean;
  onRetryList: () => void;
  hasNextPage?: boolean;
  isFetchNextPageError?: boolean;
  onRetryNextPage?: () => void;
  revealed: boolean;
  onReveal: () => void;
  onPrev: () => void;
  onNext: () => void;
  onReview: (grade: FsrsGrade) => void;
  onToggleDoneAndAdvance: () => void;
  canUndo?: boolean;
  isUndoing?: boolean;
  onUndo?: () => void;
  isFocused?: boolean;
  onToggleFocus?: () => void;
}) {
  const setLightboxImage = useSetAtom(lightboxImageAtom);
  const [audioState, setAudioState] = useState<AudioState>({
    word: null,
    accent: null,
    activeUrl: null,
    activeSentenceKey: null,
    playing: false,
  });

  useEffect(() => subscribeAudio(setAudioState), []);

  if (!item) {
    return (
      <div className="mx-auto flex h-full min-h-0 w-full max-w-[700px] flex-col px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+14px)] min-[640px]:px-5 min-[640px]:py-5 min-[960px]:p-7">
        <div
          className="my-1 flex min-h-0 flex-1 flex-col items-center justify-center gap-3 rounded-xl border p-6 text-center"
          style={{
            backgroundColor: "var(--surface)",
            borderColor: "var(--border)",
          }}
        >
          {isListError ? (
            <>
              <p className="text-[15px]" style={{ color: "var(--muted)" }}>
                {isSearching ? "搜索失败，请重试" : "加载单词列表失败"}
              </p>
              <button type="button" className="wf-btn" onClick={onRetryList}>
                重试
              </button>
            </>
          ) : isListFetching ? (
            <p className="text-[15px]" style={{ color: "var(--muted)" }}>
              正在查询...
            </p>
          ) : isSearching ? (
            <p className="text-[15px]" style={{ color: "var(--muted)" }}>
              未找到匹配的单词或释义
            </p>
          ) : listTab === ListTabType.DUE ? (
            <>
              <p className="text-[15px]" style={{ color: "var(--muted)" }}>
                {dueScope === "all"
                  ? "全库暂时没有待复习的单词"
                  : "当前词书暂时没有待复习的单词"}
              </p>
              {dueScope === "book" && dueCount === 0 && totalDue > 0 ? (
                <button
                  type="button"
                  className="wf-btn wf-tabular"
                  onClick={onSwitchToAllDue}
                >
                  {`查看全库待复习 (${totalDue} 词)`}
                </button>
              ) : null}
            </>
          ) : listTab === ListTabType.DONE ? (
            <p className="text-[15px]" style={{ color: "var(--muted)" }}>
              还没有已掌握的单词
            </p>
          ) : listTab === ListTabType.UNDONE ? (
            <p className="text-[15px]" style={{ color: "var(--muted)" }}>
              当前词书已全部学完或加入复习
            </p>
          ) : (
            <p className="text-[15px]" style={{ color: "var(--muted)" }}>
              当前列表为空
            </p>
          )}
        </div>
      </div>
    );
  }

  const uk = bundle?.word.ukPronounce ?? item.ukPronounce;
  const us = bundle?.word.usPronounce ?? item.usPronounce;
  const remember = bundle?.word.remember ?? item.remember;
  const atlas = bundle?.atlas ?? null;
  const translations = bundle?.translations ?? [];
  const atlasExamples = atlas?.examples ?? [];
  const fallbackSentence =
    atlasExamples.length === 0 ? bundle?.sentences?.[0] : undefined;
  const showIntervals = Boolean(bundle) || item.memoryStatus !== "review";
  const preview = previewFsrsIntervals(bundle?.memory ?? null, nowMs);

  const statusText =
    item.memoryStatus === "mastered"
      ? "已掌握"
      : item.memoryStatus === "review"
        ? formatMemoryRowBadge(item.memoryStatus, item.dueAt, nowMs)
        : "未学";
  const isDueNow = statusText === "待复习";
  const hasNoteBlock = Boolean(atlas?.tip || remember);
  const lapses = bundle?.memory.lapses ?? item.lapses ?? 0;

  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-[700px] flex-col px-3.5 pt-2 pb-[calc(env(safe-area-inset-bottom)+10px)] min-[640px]:px-5 min-[640px]:py-4 min-[960px]:p-6">
      <div
        className="flex shrink-0 items-center justify-between gap-2 text-[13px]"
        style={{ color: "var(--muted)" }}
      >
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            className="wf-icon-btn h-9 w-9 min-[640px]:h-7 min-[640px]:w-7"
            disabled={index <= 0}
            aria-label="上一个单词"
            onClick={onPrev}
          >
            <ChevronLeft size={16} strokeWidth={1.7} aria-hidden="true" />
          </button>
          <span className="wf-tabular">
            {isSearching
              ? `第 ${index + 1} / ${total} 条`
              : `第 ${displayPosition} / ${displayTotal} 词`}
          </span>
          <button
            type="button"
            className="wf-icon-btn h-9 w-9 min-[640px]:h-7 min-[640px]:w-7"
            disabled={index >= total - 1 && !hasNextPage}
            aria-label="下一个单词"
            onClick={onNext}
          >
            <ChevronRight size={16} strokeWidth={1.7} aria-hidden="true" />
          </button>
        </div>

        <div className="flex min-w-0 items-center gap-1.5">
          {showBookName && item.bookName ? (
            <>
              <span
                className="max-w-[140px] truncate min-[640px]:max-w-[220px]"
                style={{ color: "var(--muted)" }}
              >
                {item.bookName}
              </span>
              <span aria-hidden="true" style={{ color: "var(--muted)" }}>
                ·
              </span>
            </>
          ) : null}
          <span
            className="wf-tabular shrink-0"
            style={{ color: isDueNow ? "var(--accent)" : "var(--muted)" }}
          >
            {statusText}
          </span>
          {lapses >= 2 ? (
            <>
              <span aria-hidden="true" style={{ color: "var(--muted)" }}>
                ·
              </span>
              <span
                className="wf-tabular shrink-0"
                style={{ color: "var(--muted)" }}
              >
                {`曾忘 ${lapses} 次`}
              </span>
            </>
          ) : null}
          {canUndo && onUndo ? (
            <button
              type="button"
              className="wf-icon-btn h-8 w-8 opacity-70 transition-opacity hover:opacity-100 disabled:opacity-40 min-[640px]:h-7 min-[640px]:w-7"
              disabled={isUndoing}
              title="撤销上一步 (Z)"
              aria-label="撤销上一步操作（快捷键 Z 或 Ctrl+Z）"
              onClick={onUndo}
            >
              <Undo2 size={14} strokeWidth={1.7} aria-hidden="true" />
            </button>
          ) : null}
          {onToggleFocus ? (
            <button
              type="button"
              className="wf-icon-btn h-8 w-8 opacity-75 transition-opacity hover:opacity-100 min-[640px]:h-7 min-[640px]:w-7"
              aria-pressed={isFocused}
              title={isFocused ? "展开顶栏与筛选 (Esc)" : "收起顶栏进入专注模式"}
              aria-label={
                isFocused
                  ? "退出专注模式并展开顶栏（快捷键 Esc）"
                  : "收起顶栏进入专注模式"
              }
              onClick={onToggleFocus}
            >
              {isFocused ? (
                <Minimize2 size={14} strokeWidth={1.7} aria-hidden="true" />
              ) : (
                <Maximize2 size={14} strokeWidth={1.7} aria-hidden="true" />
              )}
            </button>
          ) : null}
        </div>
      </div>

      {!revealed ? (
        <div
          className="wf-scroll my-2.5 min-h-0 flex-1 rounded-xl border p-5 min-[960px]:p-7"
          style={{
            backgroundColor: "var(--surface)",
            borderColor: "var(--border)",
          }}
        >
          <div className="flex min-h-full flex-col justify-center">
            <div className="flex flex-col items-center text-center">
              <h2
                className="wf-serif break-words text-[34px] leading-tight font-bold tracking-[-0.02em] min-[960px]:text-[44px]"
                style={{ color: "var(--fg)" }}
              >
                {item.word}
              </h2>
              <div className="mt-4">
                <AudioControls
                  word={item.word}
                  ukPronounce={uk}
                  usPronounce={us}
                  ukAudioUrl={atlas?.ukAudioUrl}
                  usAudioUrl={atlas?.usAudioUrl}
                />
              </div>
            </div>

            <div
              className="mt-7 border-t pt-6"
              style={{ borderColor: "var(--border)" }}
            >
              <div className="flex flex-col items-center gap-2 py-2 text-center">
                <span
                  className="hidden text-[13px] min-[640px]:inline"
                  style={{ color: "var(--muted)" }}
                >
                  按 Space 揭晓释义，或直接 A/S/D/F 秒评
                </span>
                <span
                  className="text-[13px] min-[640px]:hidden"
                  style={{ color: "var(--muted)" }}
                >
                  点击下方按钮揭晓释义
                </span>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div
          className="wf-scroll my-2 min-h-0 flex-1 rounded-xl border p-3.5 min-[640px]:p-5 min-[960px]:p-6"
          style={{
            backgroundColor: "var(--surface)",
            borderColor: "var(--border)",
          }}
        >
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-left">
            <h2
              className="wf-serif break-words text-[26px] leading-tight font-bold tracking-[-0.02em] min-[640px]:text-[32px] min-[960px]:text-[36px]"
              style={{ color: "var(--fg)" }}
            >
              {item.word}
            </h2>
            <AudioControls
              compact
              word={item.word}
              ukPronounce={uk}
              usPronounce={us}
              ukAudioUrl={atlas?.ukAudioUrl}
              usAudioUrl={atlas?.usAudioUrl}
            />
          </div>

          <div
            className="mt-2.5 space-y-2.5 border-t pt-2.5 min-[640px]:mt-3 min-[640px]:space-y-3.5 min-[640px]:pt-3"
            style={{ borderColor: "var(--border)" }}
          >
            <div className="flex flex-row items-start gap-3 min-[640px]:gap-4">
              <div className="min-w-0 flex-1 space-y-2">
                {translations.length > 0 ? (
                  <dl className="space-y-1.5">
                    {translations.map((t) => (
                      <div
                        key={t.id}
                        className="grid grid-cols-[minmax(36px,auto)_minmax(0,1fr)] items-baseline gap-1.5 text-[15px] leading-snug min-[640px]:grid-cols-[minmax(46px,auto)_minmax(0,1fr)] min-[640px]:gap-2"
                      >
                        <dt
                          className="text-[13px] italic"
                          style={{ color: "var(--muted)" }}
                        >
                          {t.pos ? `${t.pos}.` : ""}
                        </dt>
                        <dd style={{ color: "var(--fg)" }}>{t.transCn}</dd>
                      </div>
                    ))}
                  </dl>
                ) : item.transPreview ? (
                  <p
                    className="text-[15px] leading-snug"
                    style={{ color: "var(--fg)" }}
                  >
                    {item.transPreview}
                  </p>
                ) : isBundleLoading ? (
                  <p className="text-[13px]" style={{ color: "var(--muted)" }}>
                    正在加载释义...
                  </p>
                ) : null}

                {isBundleError && !bundle ? (
                  <div className="flex items-center gap-3 text-[13px]">
                    <span style={{ color: "var(--muted)" }}>
                      {translations.length > 0 || item.transPreview
                        ? "完整释义与例句加载失败"
                        : "释义加载失败"}
                    </span>
                    {onRetryBundle ? (
                      <button
                        type="button"
                        className="wf-btn h-8"
                        onClick={onRetryBundle}
                      >
                        重试
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>

              {atlas?.illustrationUrl ? (
                <button
                  type="button"
                  className="wf-atlas-thumb h-[104px] w-[104px] shrink-0 min-[640px]:h-[136px] min-[640px]:w-[136px] min-[960px]:h-[156px] min-[960px]:w-[156px]"
                  aria-label={`放大查看 ${item.word} 插画`}
                  onClick={() =>
                    setLightboxImage({
                      url: atlas.illustrationUrl!,
                      word: item.word,
                    })
                  }
                >
                  <img
                    src={atlas.illustrationUrl}
                    alt={`${item.word} 记忆插画`}
                    className="block h-full w-full object-cover"
                    decoding="async"
                  />
                </button>
              ) : null}
            </div>

            {hasNoteBlock ? (
              <div
                className="space-y-1 rounded-lg px-3 py-2 text-[14px] leading-snug min-[640px]:px-3.5 min-[640px]:py-2.5 min-[640px]:text-[14.5px] min-[640px]:leading-relaxed"
                style={{
                  backgroundColor: "var(--surface-subtle)",
                  color: "var(--fg)",
                }}
              >
                {atlas?.tip ? (
                  <p className="m-0">
                    <span
                      className="mr-2 text-[13px] font-medium"
                      style={{ color: "var(--muted)" }}
                    >
                      用法辨析
                    </span>
                    {atlas.tip}
                  </p>
                ) : null}
                {remember ? (
                  <p className="m-0">
                    <span
                      className="mr-2 text-[13px] font-medium"
                      style={{ color: "var(--muted)" }}
                    >
                      助记
                    </span>
                    {remember}
                  </p>
                ) : null}
              </div>
            ) : null}

            {atlasExamples.length > 0 ? (
              <div
                className="space-y-2 border-t pt-2.5 min-[640px]:space-y-2.5 min-[640px]:pt-3"
                style={{ borderColor: "var(--border)" }}
              >
                {atlasExamples.map((ex, idx) => {
                  const sentenceKey = `fc-atlas-${item.slug}-${ex.kind}-${idx}`;
                  const isPlaying =
                    audioState.playing &&
                    audioState.activeSentenceKey === sentenceKey;
                  const kindLabel =
                    ex.kind === "ielts" ? "雅思学术" : "日常语境";

                  return (
                    <div
                      key={`fc-${ex.kind}-${idx}`}
                      className={`wf-sentence-item -mx-2 space-y-0.5 px-2 py-1 ${isPlaying ? "wf-sentence-active" : ""}`}
                    >
                      <div
                        className="pl-[32px] text-[12.5px] font-medium"
                        style={{
                          color: isPlaying ? "var(--accent)" : "var(--muted)",
                        }}
                      >
                        {kindLabel}
                      </div>
                      <div className="flex items-start gap-1.5">
                        <button
                          type="button"
                          className={`wf-sentence-icon-btn mt-[1px] ${isPlaying ? "wf-sentence-icon-btn-active" : ""}`}
                          aria-pressed={isPlaying}
                          aria-label={
                            isPlaying
                              ? `暂停${kindLabel}例句朗读`
                              : `朗读${kindLabel}例句`
                          }
                          title={isPlaying ? "暂停" : "朗读"}
                          onClick={() =>
                            playSentenceAudio({
                              key: sentenceKey,
                              text: ex.en,
                              audioUrl: ex.audioUrl,
                              accent: preferredAccent,
                            })
                          }
                        >
                          <Volume2
                            size={15}
                            strokeWidth={1.8}
                            aria-hidden="true"
                          />
                        </button>
                        <div className="min-w-0 flex-1 space-y-1">
                          <p
                            className="text-[14px] leading-snug min-[640px]:text-[15px] min-[640px]:leading-relaxed"
                            style={{ color: "var(--fg)" }}
                          >
                            <LinkWord text={ex.en} />
                          </p>
                          <p
                            className="text-[13px] leading-snug"
                            style={{ color: "var(--muted)" }}
                          >
                            {ex.zh}
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : fallbackSentence ? (() => {
              const sentenceKey = `fc-extra-${fallbackSentence.id}`;
              const isPlaying =
                audioState.playing &&
                audioState.activeSentenceKey === sentenceKey;

              return (
                <div
                  className={`wf-sentence-item -mx-2 flex items-start gap-1.5 border-t px-2 pt-2.5 pb-1 ${isPlaying ? "wf-sentence-active" : ""}`}
                  style={{ borderColor: "var(--border)" }}
                >
                  <button
                    type="button"
                    className={`wf-sentence-icon-btn mt-[1px] ${isPlaying ? "wf-sentence-icon-btn-active" : ""}`}
                    aria-pressed={isPlaying}
                    aria-label={isPlaying ? "暂停例句朗读" : "朗读例句"}
                    title={isPlaying ? "暂停" : "朗读"}
                    onClick={() =>
                      playSentenceAudio({
                        key: sentenceKey,
                        text: fallbackSentence.content,
                        accent: preferredAccent,
                      })
                    }
                  >
                    <Volume2 size={15} strokeWidth={1.8} aria-hidden="true" />
                  </button>
                  <div className="min-w-0 flex-1">
                    <p
                      className="text-[14px] leading-snug min-[640px]:text-[15px] min-[640px]:leading-relaxed"
                      style={{ color: "var(--fg)" }}
                    >
                      <LinkWord text={fallbackSentence.content} />
                    </p>
                    <p
                      className="mt-0.5 text-[13px] leading-snug"
                      style={{ color: "var(--muted)" }}
                    >
                      {fallbackSentence.transCn}
                    </p>
                  </div>
                </div>
              );
            })() : null}
          </div>
        </div>
      )}

      {isFetchNextPageError && hasNextPage ? (
        <div
          className="mb-2 flex shrink-0 items-center justify-center gap-2.5 text-[13px]"
          style={{ color: "var(--muted)" }}
        >
          <span>加载后续单词失败</span>
          {onRetryNextPage ? (
            <button
              type="button"
              className="wf-btn h-8 px-3"
              onClick={onRetryNextPage}
            >
              重试
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Bottom action bar */}
      {!revealed ? (
        <div className="flex shrink-0 items-center justify-between gap-2">
          <button
            type="button"
            className="wf-btn hidden h-10 px-4 min-[640px]:inline-flex"
            disabled={index <= 0}
            onClick={onPrev}
          >
            <ChevronLeft size={16} strokeWidth={1.8} aria-hidden="true" />
            <span>上一个</span>
          </button>

          <button
            type="button"
            className="wf-btn wf-btn-primary h-11 w-full px-5 min-[640px]:h-10 min-[640px]:w-auto"
            onClick={onReveal}
          >
            <Eye size={16} strokeWidth={1.8} aria-hidden="true" />
            <span>揭晓释义</span>
          </button>

          <button
            type="button"
            className="wf-btn hidden h-10 px-4 min-[640px]:inline-flex"
            disabled={index >= total - 1 && !hasNextPage}
            onClick={onNext}
          >
            <span>下一个</span>
            <ChevronRight size={16} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>
      ) : (
        <div className="shrink-0">
          <div className="grid grid-cols-2 gap-2 min-[640px]:grid-cols-4">
            <button
              type="button"
              className="wf-btn wf-grade-again wf-tabular h-11 w-full min-w-0 justify-center px-3 min-[640px]:h-10 min-[640px]:justify-between"
              onClick={() => onReview("again")}
            >
              <span className="truncate">
                {showIntervals ? `忘了 · ${preview.again}` : "忘了"}
              </span>
              <kbd
                className="hidden shrink-0 text-[13px] font-normal opacity-75 min-[640px]:inline"
                style={{ fontFamily: "var(--font-sans)" }}
                aria-hidden="true"
              >
                A
              </kbd>
            </button>
            <button
              type="button"
              className="wf-btn wf-grade-hard wf-tabular h-11 w-full min-w-0 justify-center px-3 min-[640px]:h-10 min-[640px]:justify-between"
              onClick={() => onReview("hard")}
            >
              <span className="truncate">
                {showIntervals ? `模糊 · ${preview.hard}` : "模糊"}
              </span>
              <kbd
                className="hidden shrink-0 text-[13px] font-normal opacity-75 min-[640px]:inline"
                style={{ fontFamily: "var(--font-sans)" }}
                aria-hidden="true"
              >
                S
              </kbd>
            </button>
            <button
              type="button"
              className="wf-btn wf-btn-primary wf-tabular h-11 w-full min-w-0 justify-center px-3 min-[640px]:h-10 min-[640px]:justify-between"
              onClick={() => onReview("good")}
            >
              <span className="truncate">
                {showIntervals
                  ? `记得 · ${item.isDone ? "保持" : preview.good}`
                  : "记得"}
              </span>
              <kbd
                className="hidden shrink-0 text-[13px] font-normal opacity-75 min-[640px]:inline"
                style={{ fontFamily: "var(--font-sans)" }}
                aria-hidden="true"
              >
                D
              </kbd>
            </button>
            <button
              type="button"
              className="wf-btn h-11 w-full min-w-0 justify-center px-3 min-[640px]:h-10 min-[640px]:justify-between"
              aria-pressed={item.isDone}
              onClick={onToggleDoneAndAdvance}
            >
              <span className="inline-flex min-w-0 items-center gap-1">
                <Check
                  size={14}
                  strokeWidth={2}
                  className="shrink-0"
                  aria-hidden="true"
                />
                <span className="truncate">
                  {item.isDone ? "已掌握" : "直接掌握"}
                </span>
              </span>
              <kbd
                className="hidden shrink-0 text-[13px] font-normal opacity-75 min-[640px]:inline"
                style={{ fontFamily: "var(--font-sans)" }}
                aria-hidden="true"
              >
                F
              </kbd>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
