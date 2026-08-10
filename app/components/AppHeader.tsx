import { Button } from "@heroui/react";
import { Monitor, Moon, Sun } from "lucide-react";
import { useAppTheme } from "~/hooks/useAppTheme";
import { CloseMenuButton } from "./CloseMenuButton";
import { LuIcon } from "./LuIcon";
import { SettingButton } from "./SettingButton";

export const AppHeader = () => {
  const { cycleTheme, themeMode } = useAppTheme();
  const themeIcon =
    themeMode === "system" ? Monitor : themeMode === "dark" ? Moon : Sun;
  const themeLabel =
    themeMode === "system"
      ? "跟随设备"
      : themeMode === "dark"
        ? "深色"
        : "浅色";

  return (
    <div className="border-foreground-100 flex h-18.75 items-center justify-between border-b px-4">
      <div className="flex items-center gap-2" aria-label="WordsFunny">
        <span className="font-merriweathers text-lg font-semibold">
          WordsFunny
        </span>
      </div>
      <div className="flex items-center gap-1">
        <SettingButton />
        <Button
          variant="light"
          isIconOnly
          aria-label={`当前主题：${themeLabel}，点击切换`}
          title={`当前主题：${themeLabel}`}
          onPress={cycleTheme}
        >
          <LuIcon icon={themeIcon} />
        </Button>
        <CloseMenuButton />
      </div>
    </div>
  );
};
