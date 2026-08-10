import { useTheme } from "next-themes";

export type AppTheme = "system" | "light" | "dark";

const themeOrder: AppTheme[] = ["system", "light", "dark"];

export const useAppTheme = () => {
  const { resolvedTheme, setTheme, theme } = useTheme();

  const themeMode: AppTheme = themeOrder.includes(theme as AppTheme)
    ? (theme as AppTheme)
    : "system";
  const isDarkMode = resolvedTheme === "dark";

  const setThemeMode = (nextTheme: AppTheme) => {
    setTheme(nextTheme);
  };

  const cycleTheme = () => {
    const currentIndex = themeOrder.indexOf(themeMode);
    setTheme(themeOrder[(currentIndex + 1) % themeOrder.length]);
  };

  return { cycleTheme, isDarkMode, setThemeMode, themeMode };
};
