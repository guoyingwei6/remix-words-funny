import { useSetAtom } from "jotai";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  Image as ImageIcon,
  Volume2,
} from "lucide-react";
import { useEffect, useState } from "react";
import {
  playCustomAudioUrl,
  subscribeAudio,
  type AudioState,
} from "~/common/audio";
import {
  formatMemoryRowBadge,
  previewFsrsIntervals,
} from "~/common/fsrs";
import { lightboxImageAtom } from "~/common/store";
import type { FsrsGrade, IWordBundle, IWordRow } from "~/common/types";
import { AudioControls } from "./AudioControls";
import { LinkWord } from "./LinkWord";

export function FlashcardView({
  item,
  bundle,
  isBundleLoading,
  isBundleError = false,
  nowMs,
  onRetryBundle,
  index,
  total,
  hasNextPage = false,
  isFetchNextPageError = false,
  onRetryNextPage,
  revealed,
  hinted,
  onShowHint,
  onReveal,
  onPrev,
  onNext,
  onReview,
  onToggleDoneAndAdvance,
}: {
  item: IWordRow | null;
  bundle: IWordBundle | null | undefined;
  isBundleLoading: boolean;
  isBundleError?: boolean;
  nowMs?: number;
  onRetryBundle?: () => void;
  index: number;
  total: number;
  hasNextPage?: boolean;
  isFetchNextPageError?: boolean;
  onRetryNextPage?: () => void;
  revealed: boolean;
  hinted: boolean;
  onShowHint: () => void;
  onReveal: () => void;
  onPrev: () => void;
  onNext: () => void;
  onReview: (grade: FsrsGrade) => void;
  onToggleDoneAndAdvance: () => void;
}) {
  const setLightboxImage = useSetAtom(lightboxImageAtom);
  const [audioState, setAudioState] = useState<AudioState>({
    word: null,
    accent: null,
    activeUrl: null,
    playing: false,
  });

  useEffect(() => subscribeAudio(setAudioState), []);

  if (!item) {
    return (
      <div
        className="flex h-full items-center justify-center p-8 text-[15px]"
        style={{ color: "var(--muted)" }}
      >
        当前列表没有可背诵的单词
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

  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-[700px] flex-col p-5 min-[960px]:p-7">
      <div
        className="flex shrink-0 items-center justify-between gap-2 text-[13px]"
        style={{ color: "var(--muted)" }}
      >
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            className="wf-icon-btn h-7 w-7"
            disabled={index <= 0}
            aria-label="上一个单词"
            onClick={onPrev}
          >
            <ChevronLeft size={16} strokeWidth={1.7} aria-hidden="true" />
          </button>
          <span className="wf-tabular">
            第 {index + 1} / {total} 词
          </span>
          <button
            type="button"
            className="wf-icon-btn h-7 w-7"
            disabled={index >= total - 1}
            aria-label="下一个单词"
            onClick={onNext}
          >
            <ChevronRight size={16} strokeWidth={1.7} aria-hidden="true" />
          </button>
        </div>

        <span
          className="wf-tabular"
          style={{ color: isDueNow ? "var(--accent)" : "var(--muted)" }}
        >
          {statusText}
        </span>
      </div>

      <div
        className="wf-scroll my-3 min-h-0 flex-1 rounded-xl border p-6 min-[960px]:p-7"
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

          {!revealed && hinted && atlas?.illustrationUrl ? (
            <button
              type="button"
              className="wf-atlas-thumb mt-6 h-[180px] w-[180px] min-[960px]:h-[220px] min-[960px]:w-[220px]"
              aria-label={`放大查看 ${item.word} 插画提示`}
              onClick={() =>
                setLightboxImage({
                  url: atlas.illustrationUrl!,
                  word: item.word,
                })
              }
            >
              <img
                src={atlas.illustrationUrl}
                alt={`${item.word} 记忆插画提示`}
                className="block h-full w-full object-cover"
                decoding="async"
              />
            </button>
          ) : null}
        </div>

        <div
          className="mt-7 border-t pt-6"
          style={{ borderColor: "var(--border)" }}
        >
          {!revealed ? (
            <div className="flex flex-col items-center gap-2 py-2 text-center">
              <span className="text-[13px]" style={{ color: "var(--muted)" }}>
                {hinted
                  ? "已看图提示，揭晓后建议选「模糊」"
                  : atlas?.illustrationUrl
                    ? "按 Space 揭晓，I 看图提示，或直接 A/S/D/F 秒评"
                    : "按 Space 揭晓，或直接 A/S/D/F 秒评"}
              </span>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-col gap-4 min-[640px]:flex-row min-[640px]:items-start">
                <div className="min-w-0 flex-1 space-y-3">
                  {translations.length > 0 ? (
                    <dl className="space-y-2">
                      {translations.map((t) => (
                        <div
                          key={t.id}
                          className="grid grid-cols-[50px_minmax(0,1fr)] items-baseline gap-2 text-[15px]"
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
                    <p className="text-[15px]" style={{ color: "var(--fg)" }}>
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
                    className="wf-atlas-thumb h-[140px] w-[140px] self-center min-[640px]:self-start min-[960px]:h-[160px] min-[960px]:w-[160px]"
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
                  className="space-y-1.5 rounded-lg px-3.5 py-2.5 text-[15px] leading-relaxed"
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
                  className="space-y-3 border-t pt-3.5"
                  style={{ borderColor: "var(--border)" }}
                >
                  {atlasExamples.map((ex, idx) => {
                    const isPlaying =
                      Boolean(ex.audioUrl) &&
                      audioState.playing &&
                      audioState.activeUrl === ex.audioUrl;
                    const kindLabel =
                      ex.kind === "ielts" ? "雅思学术" : "日常语境";

                    return (
                      <div
                        key={`fc-${ex.kind}-${idx}`}
                        className={`wf-sentence-item space-y-1 ${isPlaying ? "wf-sentence-active px-2.5 py-2" : ""}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className="text-[13px] font-medium"
                            style={{
                              color: isPlaying
                                ? "var(--accent)"
                                : "var(--muted)",
                            }}
                          >
                            {kindLabel}
                          </span>
                          {ex.audioUrl ? (
                            <button
                              type="button"
                              className={`wf-sentence-audio-btn ${isPlaying ? "wf-sentence-audio-btn-active" : ""}`}
                              aria-pressed={isPlaying}
                              aria-label={
                                isPlaying
                                  ? `暂停${kindLabel}例句朗读`
                                  : `朗读${kindLabel}例句`
                              }
                              onClick={() => playCustomAudioUrl(ex.audioUrl!)}
                            >
                              <Volume2
                                size={14}
                                strokeWidth={1.7}
                                aria-hidden="true"
                              />
                              <span>{isPlaying ? "暂停" : "朗读"}</span>
                            </button>
                          ) : null}
                        </div>
                        <p
                          className="text-[15px] leading-relaxed"
                          style={{ color: "var(--fg)" }}
                        >
                          <LinkWord text={ex.en} />
                        </p>
                        <p
                          className="text-[13px]"
                          style={{ color: "var(--muted)" }}
                        >
                          {ex.zh}
                        </p>
                      </div>
                    );
                  })}
                </div>
              ) : fallbackSentence ? (
                <div
                  className="border-t pt-3.5"
                  style={{ borderColor: "var(--border)" }}
                >
                  <p
                    className="text-[15px] leading-relaxed"
                    style={{ color: "var(--fg)" }}
                  >
                    <LinkWord text={fallbackSentence.content} />
                  </p>
                  <p
                    className="mt-1 text-[13px]"
                    style={{ color: "var(--muted)" }}
                  >
                    {fallbackSentence.transCn}
                  </p>
                </div>
              ) : null}
            </div>
          )}
        </div>
        </div>
      </div>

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
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            className="wf-btn h-10 px-4"
            disabled={index <= 0}
            onClick={onPrev}
          >
            <ChevronLeft size={16} strokeWidth={1.8} aria-hidden="true" />
            <span>上一个</span>
          </button>

          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              className="wf-btn wf-btn-primary h-10 px-5"
              onClick={onReveal}
            >
              <Eye size={16} strokeWidth={1.8} aria-hidden="true" />
              <span>揭晓释义</span>
            </button>
            {atlas?.illustrationUrl && !hinted ? (
              <button
                type="button"
                className="wf-btn h-10 px-4"
                onClick={onShowHint}
              >
                <ImageIcon size={15} strokeWidth={1.8} aria-hidden="true" />
                <span>看图提示 (I)</span>
              </button>
            ) : null}
          </div>

          <button
            type="button"
            className="wf-btn h-10 px-4"
            disabled={index >= total - 1}
            onClick={onNext}
          >
            <span>下一个</span>
            <ChevronRight size={16} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>
      ) : (
        <div className="shrink-0 space-y-2">
          {hinted ? (
            <p
              className="m-0 text-center text-[13px]"
              style={{ color: "var(--warn)" }}
            >
              已看图提示，建议选「模糊」
            </p>
          ) : null}
          <div className="grid grid-cols-2 gap-2 min-[640px]:grid-cols-4">
            <button
              type="button"
              className="wf-btn wf-grade-again wf-tabular h-10 w-full min-w-0 justify-between px-3"
              onClick={() => onReview("again")}
            >
              <span className="truncate">
                {showIntervals ? `忘了 · ${preview.again}` : "忘了"}
              </span>
              <kbd
                className="shrink-0 text-[13px] font-normal opacity-75"
                style={{ fontFamily: "var(--font-sans)" }}
                aria-hidden="true"
              >
                A
              </kbd>
            </button>
            <button
              type="button"
              className={`wf-btn wf-tabular h-10 w-full min-w-0 justify-between px-3 ${hinted ? "wf-grade-hard-primary" : "wf-grade-hard"}`}
              onClick={() => onReview("hard")}
            >
              <span className="truncate">
                {showIntervals ? `模糊 · ${preview.hard}` : "模糊"}
              </span>
              <kbd
                className="shrink-0 text-[13px] font-normal opacity-75"
                style={{ fontFamily: "var(--font-sans)" }}
                aria-hidden="true"
              >
                S
              </kbd>
            </button>
            <button
              type="button"
              className={`wf-btn wf-tabular h-10 w-full min-w-0 justify-between px-3 ${!hinted ? "wf-btn-primary" : "wf-grade-good"}`}
              onClick={() => onReview("good")}
            >
              <span className="truncate">
                {showIntervals
                  ? `记得 · ${item.isDone ? "保持" : preview.good}`
                  : "记得"}
              </span>
              <kbd
                className="shrink-0 text-[13px] font-normal opacity-75"
                style={{ fontFamily: "var(--font-sans)" }}
                aria-hidden="true"
              >
                D
              </kbd>
            </button>
            <button
              type="button"
              className="wf-btn h-10 w-full min-w-0 justify-between px-3"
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
                className="shrink-0 text-[13px] font-normal opacity-75"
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
