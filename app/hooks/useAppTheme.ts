import { useCallback, useEffect, useState } from "react";

export type AppTheme = "system" | "light" | "dark";

const STORAGE_KEY = "wf_theme";
const ORDER: AppTheme[] = ["system", "light", "dark"];

function applyDomTheme(mode: AppTheme) {
  if (typeof document === "undefined") return;
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const dark = mode === "dark" || (mode === "system" && prefersDark);
  document.documentElement.classList.toggle("dark", dark);
  document.documentElement.dataset.themePref = mode;
}

export function useAppTheme() {
  const [themeMode, setThemeState] = useState<AppTheme>("system");
  const [isDarkMode, setIsDarkMode] = useState(false);

  useEffect(() => {
    const saved = (localStorage.getItem(STORAGE_KEY) || "system") as AppTheme;
    const mode = ORDER.includes(saved) ? saved : "system";
    setThemeState(mode);
    applyDomTheme(mode);
    setIsDarkMode(document.documentElement.classList.contains("dark"));

    const mql = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      const cur = (localStorage.getItem(STORAGE_KEY) || "system") as AppTheme;
      if (cur === "system") {
        applyDomTheme("system");
        setIsDarkMode(document.documentElement.classList.contains("dark"));
      }
    };
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, []);

  const setThemeMode = useCallback((next: AppTheme) => {
    localStorage.setItem(STORAGE_KEY, next);
    setThemeState(next);
    applyDomTheme(next);
    setIsDarkMode(document.documentElement.classList.contains("dark"));
  }, []);

  const cycleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next = ORDER[(ORDER.indexOf(prev) + 1) % ORDER.length];
      localStorage.setItem(STORAGE_KEY, next);
      applyDomTheme(next);
      setIsDarkMode(document.documentElement.classList.contains("dark"));
      return next;
    });
  }, []);

  return { themeMode, isDarkMode, setThemeMode, cycleTheme };
}
