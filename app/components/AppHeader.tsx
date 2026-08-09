import { Button } from "@heroui/react";
import { Moon, Sun } from "lucide-react";
import { useAppTheme } from "~/hooks/useAppTheme";
import { CloseMenuButton } from "./CloseMenuButton";
import { GithubIconButton } from "./GithubIconButton";
import { LuIcon } from "./LuIcon";
import { SettingButton } from "./SettingButton";

export const AppHeader = () => {
  const { isDarkMode, toggleTheme } = useAppTheme();

  return (
    <div className="border-foreground-100 flex h-18.75 items-center justify-between border-b px-4">
      <div className="flex items-center gap-2" aria-label="WordsFunny">
        <span className="font-merriweathers text-lg font-semibold">
          WordsFunny
        </span>
      </div>
      <div className="flex items-center gap-1">
        <SettingButton />
        <GithubIconButton />
        <Button
          variant="light"
          isIconOnly
          aria-label={isDarkMode ? "切换到浅色模式" : "切换到深色模式"}
          onPress={toggleTheme}
        >
          <LuIcon icon={isDarkMode ? Moon : Sun} />
        </Button>
        <CloseMenuButton />
      </div>
    </div>
  );
};
