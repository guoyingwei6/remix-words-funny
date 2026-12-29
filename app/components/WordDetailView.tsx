import { useSetAtom } from "jotai";
import { Check, Undo2, Volume2, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { href, Link } from "react-router";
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
import {
  isSearchOpenAtom,
  isWordDrawerOpenAtom,
  lightboxImageAtom,
  searchScopeAtom,
  searchWordAtom,
} from "~/common/store";
import type { FsrsGrade, IWordBundle } from "~/common/types";
import {
  useWordDoneMutation,
  useWordReviewMutation,
} from "~/hooks/useWordDoneMutation";
import { AudioControls } from "./AudioControls";
import { LinkWord } from "./LinkWord";

const REMEMBER_STOPWORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "not",
  "from",
  "into",
  "that",
  "this",
  "are",
  "was",
  "were",
  "has",
  "have",
  "had",
  "one",
  "two",
  "all",
  "can",
  "out",
  "off",
  "you",
  "your",
  "his",
  "her",
  "its",
  "our",
  "who",
  "why",
  "how",
  "but",
  "too",
  "very",
  "like",
  "just",
  "more",
  "some",
  "only",
  "also",
  "than",
  "then",
  "when",
  "word",
  "root",
]);

function renderLinkedRemember(
  remember: string,
  currentWord: string,
  onLookup: (keyword: string) => void,
) {
  const currentLower = currentWord.trim().toLowerCase();
  return remember.split(/([A-Za-z]{3,})/g).map((part, idx) => {
    if (!/^[A-Za-z]{3,}$/.test(part)) return part;
    const lower = part.toLowerCase();
    if (lower === currentLower || REMEMBER_STOPWORDS.has(lower)) return part;
    return (
      <button
        key={idx}
        type="button"
        className="wf-link-word font-medium"
        title={`在当前词书中查找含「${lower}」的同根/同类词`}
        onClick={() => onLookup(lower)}
      >
        {part}
      </button>
    );
  });
}

export function WordDetailView({
  bundle,
  isLoading,
  isError = false,
  nowMs,
  preferredAccent = "uk",
  onRetry,
  onReview,
  onToggleDone,
  onCloseDrawer,
  canUndo = false,
  isUndoing = false,
  onUndo,
}: {
  bundle: IWordBundle | null | undefined;
  isLoading: boolean;
  isError?: boolean;
  nowMs?: number;
  preferredAccent?: Accent;
  onRetry?: () => void;
  onReview?: (grade: FsrsGrade) => void;
  onToggleDone?: () => void;
  onCloseDrawer?: () => void;
  canUndo?: boolean;
  isUndoing?: boolean;
  onUndo?: () => void;
}) {
  const setSearchScope = useSetAtom(searchScopeAtom);
  const setSearchWord = useSetAtom(searchWordAtom);
  const setIsSearchOpen = useSetAtom(isSearchOpenAtom);
  const setIsWordDrawerOpen = useSetAtom(isWordDrawerOpenAtom);
  const setLightboxImage = useSetAtom(lightboxImageAtom);
  const wordDoneMutation = useWordDoneMutation();
  const wordReviewMutation = useWordReviewMutation();

  const [audioState, setAudioState] = useState<AudioState>({
    word: null,
    accent: null,
    activeUrl: null,
    activeSentenceKey: null,
    playing: false,
  });

  useEffect(() => subscribeAudio(setAudioState), []);

  const extraSentences = useMemo(() => {
    if (!bundle) return [];
    const seen = new Set(
      (bundle.atlas?.examples ?? []).map((ex) => ex.en.trim().toLowerCase()),
    );
    return bundle.sentences.filter(
      (s) => !seen.has(s.content.trim().toLowerCase()),
    );
  }, [bundle]);

  const closeButton = onCloseDrawer ? (
    <button
      type="button"
      className="wf-icon-btn"
      aria-label="关闭单词详情"
      onClick={onCloseDrawer}
    >
      <X size={18} strokeWidth={1.7} aria-hidden="true" />
    </button>
  ) : null;

  if (isLoading && !bundle) {
    return (
      <div className="space-y-4 p-6">
        <div className="flex items-start justify-between gap-4">
          <div
            className="h-9 w-44 rounded-md"
            style={{ backgroundColor: "var(--surface-subtle)" }}
          />
          {closeButton}
        </div>
        <div
          className="h-8 w-64 rounded-md"
          style={{ backgroundColor: "var(--surface-subtle)" }}
        />
        <div
          className="h-24 w-full rounded-lg"
          style={{ backgroundColor: "var(--surface-subtle)" }}
        />
      </div>
    );
  }

  if (isError && !bundle) {
    return (
      <div className="relative flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
        {closeButton ? (
          <div className="absolute top-4 right-4">{closeButton}</div>
        ) : null}
        <p className="text-[15px]" style={{ color: "var(--muted)" }}>
          单词详情加载失败
        </p>
        {onRetry ? (
          <button type="button" className="wf-btn" onClick={onRetry}>
            重试
          </button>
        ) : null}
      </div>
    );
  }

  if (!bundle) {
    return (
      <div
        className="relative flex h-full items-center justify-center p-8 text-[15px]"
        style={{ color: "var(--muted)" }}
      >
        {closeButton ? (
          <div className="absolute top-4 right-4">{closeButton}</div>
        ) : null}
        选择左侧单词查看释义、发音与例句
      </div>
    );
  }

  const {
    word,
    translations,
    phrases,
    synonyms,
    cognates,
    atlas,
    memory,
    isDone,
  } = bundle;

  const preview = previewFsrsIntervals(memory, nowMs);
  const reviewBadge =
    memory.status === "review"
      ? formatMemoryRowBadge(memory.status, memory.dueAt, nowMs)
      : "";
  const isDueNow = reviewBadge === "待复习";

  const triggerBookSearch = (keyword: string) => {
    setSearchScope("book");
    setSearchWord(keyword);
    setIsSearchOpen(true);
    setIsWordDrawerOpen(false);
  };

  const atlasExamples = atlas?.examples ?? [];
  const hasAnySentences = atlasExamples.length > 0 || extraSentences.length > 0;
  const hasNoteBlock = Boolean(atlas?.tip || word.remember);

  const handleReview = (grade: FsrsGrade) => {
    if (onReview) {
      onReview(grade);
      return;
    }
    wordReviewMutation.mutate({
      word: word.word,
      wordSlug: word.slug,
      grade,
    });
  };

  const handleToggleDone = () => {
    if (onToggleDone) {
      onToggleDone();
      return;
    }
    wordDoneMutation.mutate({ wordSlug: word.slug, done: !isDone });
  };

  return (
    <div>
      {/* Sticky fixed 4-column FSRS action bar to keep mouse targets stable across words */}
      <div
        className="sticky top-0 z-10 border-b"
        style={{
          backgroundColor: onCloseDrawer ? "var(--surface)" : "var(--bg)",
          borderColor: "var(--border)",
        }}
      >
        <div className="mx-auto flex max-w-[68ch] items-center gap-2 px-5 py-3 min-[960px]:px-7">
          <div className="grid min-w-0 flex-1 grid-cols-2 gap-2 min-[560px]:grid-cols-4">
            <button
              type="button"
              className="wf-btn wf-grade-again wf-tabular h-9 w-full min-w-0 justify-center px-2.5 min-[640px]:justify-between"
              aria-label={`忘了，${preview.again}后复习（快捷键 A 或 1）`}
              onClick={() => handleReview("again")}
            >
              <span className="truncate">{`忘了 · ${preview.again}`}</span>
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
              className="wf-btn wf-grade-hard wf-tabular h-9 w-full min-w-0 justify-center px-2.5 min-[640px]:justify-between"
              aria-label={`模糊，${preview.hard}后复习（快捷键 S 或 2）`}
              onClick={() => handleReview("hard")}
            >
              <span className="truncate">{`模糊 · ${preview.hard}`}</span>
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
              className="wf-btn wf-grade-good wf-tabular h-9 w-full min-w-0 justify-center px-2.5 min-[640px]:justify-between"
              aria-label={
                isDone
                  ? "记得，保持已掌握（快捷键 D 或 3）"
                  : `记得，${preview.good}后复习（快捷键 D 或 3）`
              }
              onClick={() => handleReview("good")}
            >
              <span className="truncate">
                {`记得 · ${isDone ? "保持" : preview.good}`}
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
              className={`wf-btn h-9 w-full min-w-0 justify-center px-2.5 min-[640px]:justify-between ${isDone ? "wf-btn-primary" : ""}`}
              aria-pressed={isDone}
              aria-label={
                isDone
                  ? "取消已掌握并重置为未学（快捷键 F 或 4）"
                  : "直接标记为已掌握（快捷键 F 或 4）"
              }
              onClick={handleToggleDone}
            >
              <span className="inline-flex min-w-0 items-center gap-1">
                <Check
                  size={14}
                  strokeWidth={2}
                  className="shrink-0"
                  aria-hidden="true"
                />
                <span className="truncate">{isDone ? "已掌握" : "直接掌握"}</span>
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
          {canUndo && onUndo ? (
            <button
              type="button"
              className="wf-icon-btn h-8 w-8 shrink-0 opacity-70 transition-opacity hover:opacity-100 disabled:opacity-40"
              disabled={isUndoing}
              title="撤销上一步 (Z)"
              aria-label="撤销上一步操作（快捷键 Z 或 Ctrl+Z）"
              onClick={onUndo}
            >
              <Undo2 size={15} strokeWidth={1.7} aria-hidden="true" />
            </button>
          ) : null}
          {closeButton}
        </div>
      </div>

      <article className="mx-auto max-w-[68ch] space-y-6 p-5 pb-[calc(env(safe-area-inset-bottom)+24px)] min-[960px]:p-7">
        <header className="space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 flex-1 space-y-3">
              <div>
                <h2
                  className="wf-serif break-words text-[30px] leading-tight font-bold tracking-[-0.02em] min-[960px]:text-[34px]"
                  style={{ color: "var(--fg)" }}
                >
                  {word.word}
                </h2>
                <p
                  className="mt-1 text-[13px] leading-relaxed"
                  style={{ color: "var(--muted)" }}
                >
                  {atlas?.cefr ? (
                    <>
                      <button
                        type="button"
                        className="wf-link-word"
                        title="查看当前词书中同 CEFR 等级单词"
                        onClick={() =>
                          triggerBookSearch(`CEFR:${atlas.cefr.toUpperCase()}`)
                        }
                      >
                        {`CEFR ${atlas.cefr}`}
                      </button>
                      {" · "}
                    </>
                  ) : null}
                  {atlas?.topicZh ? (
                    <>
                      <button
                        type="button"
                        className="wf-link-word"
                        title="查看当前词书中同主题单词"
                        onClick={() => triggerBookSearch(`#${atlas.topicZh}`)}
                      >
                        {`#${atlas.topicZh}`}
                      </button>
                      {" · "}
                    </>
                  ) : null}
                  <Link
                    to={href("/:bookSlug/words", { bookSlug: word.bookSlug })}
                    onClick={() => {
                      setSearchWord("");
                      setIsSearchOpen(false);
                      setIsWordDrawerOpen(false);
                    }}
                    className="hover:underline"
                  >
                    {word.bookName}
                  </Link>
                  {reviewBadge ? (
                    <>
                      {" · "}
                      <span
                        className="wf-tabular"
                        style={{
                          color: isDueNow ? "var(--accent)" : "var(--muted)",
                        }}
                      >
                        {reviewBadge}
                      </span>
                    </>
                  ) : null}
                  {memory.lapses >= 2 ? (
                    <>
                      {" · "}
                      <span
                        className="wf-tabular"
                        style={{ color: "var(--muted)" }}
                      >
                        {`曾忘 ${memory.lapses} 次`}
                      </span>
                    </>
                  ) : null}
                </p>
              </div>

              <AudioControls
                word={word.word}
                ukPronounce={word.ukPronounce}
                usPronounce={word.usPronounce}
                ukAudioUrl={atlas?.ukAudioUrl}
                usAudioUrl={atlas?.usAudioUrl}
              />
            </div>

            {atlas?.illustrationUrl ? (
              <button
                type="button"
                className="wf-atlas-thumb h-[112px] w-[112px] shrink-0 min-[640px]:h-[128px] min-[640px]:w-[128px] min-[960px]:h-[144px] min-[960px]:w-[144px]"
                aria-label={`放大查看 ${word.word} 插画`}
                onClick={() =>
                  setLightboxImage({
                    url: atlas.illustrationUrl!,
                    word: word.word,
                  })
                }
              >
                <img
                  src={atlas.illustrationUrl}
                  alt={`${word.word} 记忆插画`}
                  className="block h-full w-full object-cover"
                  fetchPriority="high"
                  decoding="async"
                />
              </button>
            ) : null}
          </div>

          {hasNoteBlock ? (
          <div
            className="space-y-2 rounded-lg px-3.5 py-2.5 text-[15px] leading-relaxed"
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
            {word.remember ? (
              <p className="m-0">
                <span
                  className="mr-2 text-[13px] font-medium"
                  style={{ color: "var(--muted)" }}
                >
                  助记
                </span>
                {renderLinkedRemember(
                  word.remember,
                  word.word,
                  triggerBookSearch,
                )}
              </p>
            ) : null}
          </div>
        ) : null}
      </header>

      {translations.length > 0 ? (
        <section
          className="border-t pt-5"
          style={{ borderColor: "var(--border)" }}
        >
          <h3
            className="mb-3 text-[15px] font-semibold"
            style={{ color: "var(--fg)" }}
          >
            释义
          </h3>
          <dl className="space-y-3">
            {translations.map((t) => (
              <div
                key={t.id}
                className="grid grid-cols-[52px_minmax(0,1fr)] items-baseline gap-2"
              >
                <dt
                  className="text-[13px] italic"
                  style={{ color: "var(--muted)" }}
                >
                  {t.pos ? `${t.pos}.` : ""}
                </dt>
                <dd className="min-w-0 space-y-1">
                  <div className="text-[15px]" style={{ color: "var(--fg)" }}>
                    {t.transCn}
                  </div>
                  {t.transEn ? (
                    <div
                      className="text-[13px] leading-relaxed"
                      style={{ color: "var(--muted)" }}
                    >
                      <LinkWord text={t.transEn} />
                    </div>
                  ) : null}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}

      {phrases.length > 0 ? (
        <section
          className="border-t pt-5"
          style={{ borderColor: "var(--border)" }}
        >
          <h3
            className="mb-3 text-[15px] font-semibold"
            style={{ color: "var(--fg)" }}
          >
            常用短语
          </h3>
          <ul className="space-y-2.5">
            {phrases.map((p) => (
              <li
                key={p.id}
                className="grid grid-cols-1 gap-0.5 text-[15px] sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:gap-3"
              >
                <span className="font-medium" style={{ color: "var(--fg)" }}>
                  <LinkWord text={p.content} />
                </span>
                <span style={{ color: "var(--muted)" }}>{p.transCn}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {hasAnySentences ? (
        <section
          className="border-t pt-5"
          style={{ borderColor: "var(--border)" }}
        >
          <h3
            className="mb-3 text-[15px] font-semibold"
            style={{ color: "var(--fg)" }}
          >
            双语例句
          </h3>
          <ul className="space-y-3.5">
            {atlasExamples.map((ex, idx) => {
              const sentenceKey = `detail-atlas-${word.slug}-${ex.kind}-${idx}`;
              const isPlaying =
                audioState.playing &&
                audioState.activeSentenceKey === sentenceKey;
              const kindLabel =
                ex.kind === "ielts" ? "雅思学术" : "日常语境";

              return (
                <li
                  key={`atlas-${ex.kind}-${idx}`}
                  className={`wf-sentence-item -mx-2 space-y-1 px-2 py-1.5 ${isPlaying ? "wf-sentence-active" : ""}`}
                >
                  <div
                    className="pl-[32px] text-[13px] font-medium"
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
                        className="text-[15px] leading-relaxed"
                        style={{ color: "var(--fg)" }}
                      >
                        <LinkWord text={ex.en} />
                      </p>
                      <p
                        className="text-[13px] leading-relaxed"
                        style={{ color: "var(--muted)" }}
                      >
                        {ex.zh}
                      </p>
                    </div>
                  </div>
                </li>
              );
            })}

            {extraSentences.map((s, idx) => {
              const sentenceKey = `detail-extra-${s.id}`;
              const isPlaying =
                audioState.playing &&
                audioState.activeSentenceKey === sentenceKey;

              return (
                <li
                  key={s.id}
                  className={`wf-sentence-item -mx-2 flex items-start gap-1.5 px-2 py-1.5 ${isPlaying ? "wf-sentence-active" : ""}`}
                >
                  <button
                    type="button"
                    className={`wf-sentence-icon-btn mt-[1px] ${isPlaying ? "wf-sentence-icon-btn-active" : ""}`}
                    aria-pressed={isPlaying}
                    aria-label={
                      isPlaying
                        ? `暂停补充例句 ${idx + 1} 朗读`
                        : `朗读补充例句 ${idx + 1}`
                    }
                    title={isPlaying ? "暂停" : "朗读"}
                    onClick={() =>
                      playSentenceAudio({
                        key: sentenceKey,
                        text: s.content,
                        accent: preferredAccent,
                      })
                    }
                  >
                    <Volume2 size={15} strokeWidth={1.8} aria-hidden="true" />
                  </button>
                  <div className="min-w-0 flex-1 space-y-1">
                    <p
                      className="text-[15px] leading-relaxed"
                      style={{ color: "var(--fg)" }}
                    >
                      <LinkWord text={s.content} />
                    </p>
                    <p
                      className="text-[13px] leading-relaxed"
                      style={{ color: "var(--muted)" }}
                    >
                      {s.transCn}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {synonyms.length > 0 ? (
        <section
          className="border-t pt-5"
          style={{ borderColor: "var(--border)" }}
        >
          <h3
            className="mb-3 text-[15px] font-semibold"
            style={{ color: "var(--fg)" }}
          >
            同义词
          </h3>
          <ul className="space-y-2">
            {synonyms.map((s) => (
              <li
                key={s.id}
                className="grid grid-cols-[52px_minmax(0,1fr)] items-baseline gap-2 text-[15px]"
              >
                <span
                  className="text-[13px] italic"
                  style={{ color: "var(--muted)" }}
                >
                  {s.pos ? `${s.pos}.` : ""}
                </span>
                <span className="min-w-0">
                  <LinkWord text={s.content} className="font-medium" />
                  {s.transCn ? (
                    <span
                      className="ml-2 text-[13px]"
                      style={{ color: "var(--muted)" }}
                    >
                      {s.transCn}
                    </span>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {cognates.length > 0 ? (
        <section
          className="border-t pt-5"
          style={{ borderColor: "var(--border)" }}
        >
          <h3
            className="mb-3 text-[15px] font-semibold"
            style={{ color: "var(--fg)" }}
          >
            同根词
          </h3>
          <ul className="space-y-2">
            {cognates.map((c) => (
              <li
                key={c.id}
                className="grid grid-cols-[52px_minmax(0,1fr)] items-baseline gap-2 text-[15px]"
              >
                <span
                  className="text-[13px] italic"
                  style={{ color: "var(--muted)" }}
                >
                  {c.pos ? `${c.pos}.` : ""}
                </span>
                <span className="min-w-0">
                  <LinkWord text={c.content} className="font-medium" />
                  {c.transCn ? (
                    <span
                      className="ml-2 text-[13px]"
                      style={{ color: "var(--muted)" }}
                    >
                      {c.transCn}
                    </span>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      </article>
    </div>
  );
}
