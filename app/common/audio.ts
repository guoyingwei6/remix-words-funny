export type Accent = "uk" | "us";

export type AudioState = {
  word: string | null;
  accent: Accent | null;
  activeUrl: string | null;
  activeSentenceKey: string | null;
  playing: boolean;
};

type Listener = (state: AudioState) => void;

const IDLE_STATE: AudioState = {
  word: null,
  accent: null,
  activeUrl: null,
  activeSentenceKey: null,
  playing: false,
};

let sharedAudio: HTMLAudioElement | null = null;
let activeUtterance: SpeechSynthesisUtterance | null = null;
let currentState: AudioState = IDLE_STATE;
let playToken = 0;
let currentTargetUrl = "";
let currentFallbackUrl: string | null = null;
let currentSpeechFallback: ((token: number) => void) | null = null;
const listeners = new Set<Listener>();
const MAX_PRELOADED_AUDIO = 64;
const MAX_PRELOADED_IMAGES = 128;
const preloadedAudioUrls = new Set<string>();
const preloadedImageUrls = new Set<string>();

function emit() {
  for (const fn of listeners) fn(currentState);
}

function cancelSpeechSynthesis() {
  activeUtterance = null;
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
}

function speakWithSynthesis(
  expectedToken: number,
  key: string,
  text: string,
  accent: Accent,
): void {
  sharedAudio?.pause();
  currentFallbackUrl = null;
  currentSpeechFallback = null;
  currentTargetUrl = "";
  cancelSpeechSynthesis();

  if (
    typeof window === "undefined" ||
    !("speechSynthesis" in window) ||
    typeof SpeechSynthesisUtterance === "undefined"
  ) {
    if (expectedToken === playToken) {
      currentState = IDLE_STATE;
      emit();
    }
    return;
  }

  const utterance = new SpeechSynthesisUtterance(text);
  const targetLang = accent === "uk" ? "en-GB" : "en-US";
  utterance.lang = targetLang;
  utterance.rate = 0.95;

  const voices = window.speechSynthesis
    .getVoices()
    .filter((v) => v.lang.replace("_", "-").toLowerCase() === targetLang.toLowerCase());
  const preferredVoice =
    voices.find((v) => /premium|enhanced|natural|google|siri/i.test(v.name)) ??
    voices[0];
  if (preferredVoice) utterance.voice = preferredVoice;

  activeUtterance = utterance;
  currentState = {
    word: null,
    accent: null,
    activeUrl: null,
    activeSentenceKey: key,
    playing: true,
  };
  emit();

  const finish = () => {
    if (expectedToken !== playToken) return;
    activeUtterance = null;
    currentState = IDLE_STATE;
    emit();
  };
  utterance.onend = finish;
  utterance.onerror = finish;
  window.speechSynthesis.speak(utterance);
}

function tryFallback(audio: HTMLAudioElement): boolean {
  if (!currentFallbackUrl) return false;
  const nextUrl = currentFallbackUrl;
  currentFallbackUrl = null;
  const nextToken = ++playToken;
  currentTargetUrl = new URL(nextUrl, window.location.href).href;
  audio.src = nextUrl;
  void audio.play().catch(() => {
    if (nextToken !== playToken) return;
    currentState = IDLE_STATE;
    emit();
  });
  return true;
}

function getAudio(): HTMLAudioElement {
  if (!sharedAudio) {
    sharedAudio = new Audio();
    sharedAudio.preload = "none";
    sharedAudio.addEventListener("ended", () => {
      if (activeUtterance !== null) return;
      if (currentTargetUrl && sharedAudio?.src !== currentTargetUrl) return;
      currentState = { ...currentState, playing: false };
      emit();
    });
    sharedAudio.addEventListener("pause", () => {
      if (activeUtterance !== null) return;
      if (!sharedAudio?.paused) return;
      if (currentTargetUrl && sharedAudio.src !== currentTargetUrl) return;
      currentState = { ...currentState, playing: false };
      emit();
    });
    sharedAudio.addEventListener("error", () => {
      if (activeUtterance !== null) return;
      if (currentTargetUrl && sharedAudio?.src !== currentTargetUrl) return;
      if (sharedAudio && tryFallback(sharedAudio)) return;
      if (currentSpeechFallback) {
        const cb = currentSpeechFallback;
        currentSpeechFallback = null;
        const nextToken = ++playToken;
        cb(nextToken);
        return;
      }
      currentState = IDLE_STATE;
      emit();
    });
    sharedAudio.addEventListener("playing", () => {
      if (activeUtterance !== null) return;
      if (sharedAudio?.paused) return;
      if (currentTargetUrl && sharedAudio?.src !== currentTargetUrl) return;
      currentState = { ...currentState, playing: true };
      emit();
    });
  }
  return sharedAudio;
}

export function playWordAudio(
  word: string,
  accent: Accent,
  preferredUrl?: string | null,
): void {
  if (typeof window === "undefined") return;
  const clean = word.trim().toLowerCase();
  if (!clean) return;
  const audio = getAudio();
  const type = accent === "uk" ? 1 : 2;
  const youdaoUrl = `https://dict.youdao.com/dictvoice?type=${type}&audio=${encodeURIComponent(clean)}`;
  const preferred = preferredUrl?.trim() || "";
  const targetUrl = preferred || youdaoUrl;
  const fallbackUrl = preferred && preferred !== youdaoUrl ? youdaoUrl : null;

  if (
    currentState.activeSentenceKey === null &&
    currentState.activeUrl === null &&
    currentState.word === clean &&
    currentState.accent === accent &&
    !audio.paused
  ) {
    ++playToken;
    currentFallbackUrl = null;
    currentSpeechFallback = null;
    cancelSpeechSynthesis();
    audio.pause();
    return;
  }

  const token = ++playToken;
  currentFallbackUrl = fallbackUrl;
  currentSpeechFallback = null;
  cancelSpeechSynthesis();
  currentTargetUrl = new URL(targetUrl, window.location.href).href;
  audio.pause();
  audio.src = targetUrl;
  currentState = {
    word: clean,
    accent,
    activeUrl: null,
    activeSentenceKey: null,
    playing: true,
  };
  emit();
  void audio.play().catch((err: unknown) => {
    if (token !== playToken) return;
    const errName =
      err && typeof err === "object" && "name" in err
        ? String((err as { name?: unknown }).name)
        : "";
    if (errName !== "AbortError" && errName !== "NotAllowedError") {
      if (tryFallback(audio)) return;
    }
    currentState = IDLE_STATE;
    emit();
  });
}

export function playSentenceAudio({
  key,
  text,
  audioUrl,
  accent = "uk",
}: {
  key: string;
  text: string;
  audioUrl?: string | null;
  accent?: Accent;
}): void {
  if (typeof window === "undefined") return;
  const cleanText = text.trim();
  const targetUrl = audioUrl?.trim() || "";
  if (!cleanText && !targetUrl) return;

  if (currentState.playing && currentState.activeSentenceKey === key) {
    ++playToken;
    currentFallbackUrl = null;
    currentSpeechFallback = null;
    sharedAudio?.pause();
    cancelSpeechSynthesis();
    currentState = IDLE_STATE;
    emit();
    return;
  }

  const token = ++playToken;
  currentFallbackUrl = null;
  if (!targetUrl) {
    speakWithSynthesis(token, key, cleanText, accent);
    return;
  }

  const audio = getAudio();
  cancelSpeechSynthesis();
  currentSpeechFallback = cleanText
    ? (expectedToken: number) => {
        if (expectedToken !== playToken) return;
        speakWithSynthesis(expectedToken, key, cleanText, accent);
      }
    : null;
  currentTargetUrl = new URL(targetUrl, window.location.href).href;
  audio.pause();
  audio.src = targetUrl;
  currentState = {
    word: null,
    accent: null,
    activeUrl: targetUrl,
    activeSentenceKey: key,
    playing: true,
  };
  emit();
  void audio.play().catch((err: unknown) => {
    if (token !== playToken) return;
    const errName =
      err && typeof err === "object" && "name" in err
        ? String((err as { name?: unknown }).name)
        : "";
    if (
      errName !== "AbortError" &&
      errName !== "NotAllowedError" &&
      currentSpeechFallback
    ) {
      const cb = currentSpeechFallback;
      currentSpeechFallback = null;
      const nextToken = ++playToken;
      cb(nextToken);
      return;
    }
    currentSpeechFallback = null;
    currentState = IDLE_STATE;
    emit();
  });
}

export function stopSentenceAudio(): void {
  if (currentState.activeSentenceKey === null) return;
  ++playToken;
  currentFallbackUrl = null;
  currentSpeechFallback = null;
  sharedAudio?.pause();
  cancelSpeechSynthesis();
  currentState = IDLE_STATE;
  emit();
}

export function preloadAudioUrl(url: string | null | undefined): void {
  if (typeof window === "undefined") return;
  const clean = url?.trim();
  if (!clean || preloadedAudioUrls.has(clean)) return;
  if (preloadedAudioUrls.size >= MAX_PRELOADED_AUDIO) {
    const first = preloadedAudioUrls.values().next().value;
    if (first !== undefined) preloadedAudioUrls.delete(first);
  }
  preloadedAudioUrls.add(clean);
  void fetch(clean, { credentials: "same-origin" }).catch(() => {});
}

export function preloadImageUrl(url: string | null | undefined): void {
  if (typeof window === "undefined") return;
  const clean = url?.trim();
  if (!clean || preloadedImageUrls.has(clean)) return;
  if (preloadedImageUrls.size >= MAX_PRELOADED_IMAGES) {
    const first = preloadedImageUrls.values().next().value;
    if (first !== undefined) preloadedImageUrls.delete(first);
  }
  preloadedImageUrls.add(clean);
  const img = new Image();
  img.decoding = "async";
  img.src = clean;
}

export function subscribeAudio(listener: Listener): () => void {
  listeners.add(listener);
  listener(currentState);
  return () => {
    listeners.delete(listener);
  };
}
