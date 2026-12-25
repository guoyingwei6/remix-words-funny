import { useCallback, useEffect, useState } from "react";
import type { AutoPlayMode } from "~/common/types";

const STORAGE_KEY = "wf_autoplay";
const VALID: AutoPlayMode[] = ["off", "uk", "us"];

export function useAutoPlay() {
  const [autoPlay, setAutoPlayState] = useState<AutoPlayMode>("off");

  useEffect(() => {
    const saved = (localStorage.getItem(STORAGE_KEY) || "off") as AutoPlayMode;
    if (VALID.includes(saved)) setAutoPlayState(saved);
  }, []);

  const setAutoPlay = useCallback((mode: AutoPlayMode) => {
    setAutoPlayState(mode);
    localStorage.setItem(STORAGE_KEY, mode);
  }, []);

  return { autoPlay, setAutoPlay };
}
