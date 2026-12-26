import { Volume2 } from "lucide-react";
import { useEffect, useState } from "react";
import { playWordAudio, subscribeAudio } from "~/common/audio";

export function AudioControls({
  word,
  ukPronounce,
  usPronounce,
  ukAudioUrl,
  usAudioUrl,
  compact = false,
}: {
  word: string;
  ukPronounce: string;
  usPronounce: string;
  ukAudioUrl?: string | null;
  usAudioUrl?: string | null;
  compact?: boolean;
}) {
  const [audioState, setAudioState] = useState<{
    word: string | null;
    accent: "uk" | "us" | null;
    playing: boolean;
  }>({ word: null, accent: null, playing: false });

  useEffect(() => subscribeAudio(setAudioState), []);

  const cleanWord = word.trim().toLowerCase();
  const isUkPlaying =
    audioState.playing &&
    audioState.word === cleanWord &&
    audioState.accent === "uk";
  const isUsPlaying =
    audioState.playing &&
    audioState.word === cleanWord &&
    audioState.accent === "us";
  const btnSizeClass = compact
    ? "wf-btn h-7 px-2 text-[12.5px]"
    : "wf-btn h-8 px-2.5";
  const iconSize = compact ? 13.5 : 15;

  return (
    <div
      className={`flex flex-wrap items-center ${compact ? "gap-2" : "gap-3"}`}
    >
      <button
        type="button"
        className={`${btnSizeClass} ${isUkPlaying ? "border-[var(--accent)] text-[var(--accent)]" : ""}`}
        aria-label={isUkPlaying ? "暂停英音发音" : "播放英音发音"}
        onClick={() => playWordAudio(word, "uk", ukAudioUrl)}
      >
        <Volume2 size={iconSize} strokeWidth={1.7} aria-hidden="true" />
        <span>英</span>
        {ukPronounce ? (
          <span style={{ color: isUkPlaying ? "var(--accent)" : "var(--muted)" }}>
            /{ukPronounce}/
          </span>
        ) : null}
      </button>

      <button
        type="button"
        className={`${btnSizeClass} ${isUsPlaying ? "border-[var(--accent)] text-[var(--accent)]" : ""}`}
        aria-label={isUsPlaying ? "暂停美音发音" : "播放美音发音"}
        onClick={() => playWordAudio(word, "us", usAudioUrl)}
      >
        <Volume2 size={iconSize} strokeWidth={1.7} aria-hidden="true" />
        <span>美</span>
        {usPronounce ? (
          <span style={{ color: isUsPlaying ? "var(--accent)" : "var(--muted)" }}>
            /{usPronounce}/
          </span>
        ) : null}
      </button>
    </div>
  );
}
