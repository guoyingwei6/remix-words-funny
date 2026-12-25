export type Accent = "uk" | "us";

export type AudioState = {
  word: string | null;
  accent: Accent | null;
  activeUrl: string | null;
  playing: boolean;
};

type Listener = (state: AudioState) => void;

const IDLE_STATE: AudioState = {
  word: null,
  accent: null,
  activeUrl: null,
  playing: false,
};

let sharedAudio: HTMLAudioElement | null = null;
let currentState: AudioState = IDLE_STATE;
let playToken = 0;
let currentTargetUrl = "";
const listeners = new Set<Listener>();

function emit() {
  for (const fn of listeners) fn(currentState);
}

function getAudio(): HTMLAudioElement {
  if (!sharedAudio) {
    sharedAudio = new Audio();
    sharedAudio.preload = "none";
    sharedAudio.addEventListener("ended", () => {
      if (currentTargetUrl && sharedAudio?.src !== currentTargetUrl) return;
      currentState = { ...currentState, playing: false };
      emit();
    });
    sharedAudio.addEventListener("pause", () => {
      if (!sharedAudio?.paused) return;
      if (currentTargetUrl && sharedAudio.src !== currentTargetUrl) return;
      currentState = { ...currentState, playing: false };
      emit();
    });
    sharedAudio.addEventListener("error", () => {
      if (currentTargetUrl && sharedAudio?.src !== currentTargetUrl) return;
      currentState = IDLE_STATE;
      emit();
    });
    sharedAudio.addEventListener("playing", () => {
      if (sharedAudio?.paused) return;
      if (currentTargetUrl && sharedAudio?.src !== currentTargetUrl) return;
      currentState = { ...currentState, playing: true };
      emit();
    });
  }
  return sharedAudio;
}

export function playWordAudio(word: string, accent: Accent): void {
  if (typeof window === "undefined") return;
  const clean = word.trim().toLowerCase();
  if (!clean) return;
  const audio = getAudio();
  const type = accent === "uk" ? 1 : 2;
  const targetUrl = `https://dict.youdao.com/dictvoice?type=${type}&audio=${encodeURIComponent(clean)}`;

  if (
    currentState.activeUrl === null &&
    currentState.word === clean &&
    currentState.accent === accent &&
    !audio.paused
  ) {
    audio.pause();
    return;
  }

  const token = ++playToken;
  currentTargetUrl = new URL(targetUrl, window.location.href).href;
  audio.pause();
  audio.src = targetUrl;
  currentState = { word: clean, accent, activeUrl: null, playing: true };
  emit();
  void audio.play().catch(() => {
    if (token !== playToken) return;
    currentState = IDLE_STATE;
    emit();
  });
}

export function playCustomAudioUrl(url: string): void {
  if (typeof window === "undefined") return;
  const targetUrl = url.trim();
  if (!targetUrl) return;
  const audio = getAudio();

  if (currentState.activeUrl === targetUrl && !audio.paused) {
    audio.pause();
    return;
  }

  const token = ++playToken;
  currentTargetUrl = new URL(targetUrl, window.location.href).href;
  audio.pause();
  audio.src = targetUrl;
  currentState = {
    word: null,
    accent: null,
    activeUrl: targetUrl,
    playing: true,
  };
  emit();
  void audio.play().catch(() => {
    if (token !== playToken) return;
    currentState = IDLE_STATE;
    emit();
  });
}

export function subscribeAudio(listener: Listener): () => void {
  listeners.add(listener);
  listener(currentState);
  return () => {
    listeners.delete(listener);
  };
}
