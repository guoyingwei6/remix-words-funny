import {
  Button,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
} from "@heroui/react";
import { useAtom } from "jotai";
import { Monitor, Moon, Sun } from "lucide-react";
import { isSettingModalOpenAtom } from "~/common/store";
import { useAppTheme } from "~/hooks/useAppTheme";
import { GithubButton } from "./GithubButton";
import { LuIcon } from "./LuIcon";
import { StudyCalendar } from "./StudyCalendar";

export const SettingModal = () => {
  const [isSettingModalOpen, setIsSettingModalOpen] = useAtom(
    isSettingModalOpenAtom,
  );

  const { setThemeMode, themeMode } = useAppTheme();

  const themeOptions = [
    { icon: Monitor, label: "跟随设备", value: "system" as const },
    { icon: Sun, label: "浅色", value: "light" as const },
    { icon: Moon, label: "深色", value: "dark" as const },
  ];

  return (
    <Modal
      isOpen={isSettingModalOpen}
      onOpenChange={setIsSettingModalOpen}
      backdrop="opaque"
      placement="center"
      scrollBehavior="inside"
      size="2xl"
    >
      <ModalContent>
        {() => (
          <>
            <ModalHeader>设置</ModalHeader>
            <ModalBody>
              <div className="flex flex-col gap-2 rounded-lg px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
                <span>显示模式</span>
                <div className="bg-default-100 flex rounded-xl p-1">
                  {themeOptions.map((option) => (
                    <Button
                      key={option.value}
                      size="sm"
                      variant={themeMode === option.value ? "flat" : "light"}
                      color={themeMode === option.value ? "primary" : "default"}
                      aria-pressed={themeMode === option.value}
                      onPress={() => setThemeMode(option.value)}
                      startContent={<LuIcon icon={option.icon} />}
                    >
                      {option.label}
                    </Button>
                  ))}
                </div>
              </div>
              <div className="flex flex-col gap-2">
                <div className="text-lg font-semibold">学习日历</div>
                <div className="max-w-full overflow-x-auto pb-2">
                  <StudyCalendar />
                </div>
              </div>
              <GithubButton />
            </ModalBody>
            <ModalFooter />
          </>
        )}
      </ModalContent>
    </Modal>
  );
};
