import {
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Switch,
} from "@heroui/react";
import { useAtom } from "jotai";
import { isSettingModalOpenAtom } from "~/common/store";
import { useAppTheme } from "~/hooks/useAppTheme";
import { GithubButton } from "./GithubButton";
import { StudyCalendar } from "./StudyCalendar";

export const SettingModal = () => {
  const [isSettingModalOpen, setIsSettingModalOpen] = useAtom(
    isSettingModalOpenAtom,
  );

  const { isDarkMode, toggleTheme } = useAppTheme();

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
              <div className="flex items-center justify-between rounded-lg px-3 py-2">
                <span>夜间模式</span>
                <Switch
                  aria-label="夜间模式"
                  isSelected={isDarkMode}
                  onValueChange={toggleTheme}
                />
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
