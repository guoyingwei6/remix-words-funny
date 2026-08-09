import { ToastProvider } from "@heroui/react";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import { ProgressBar } from "./ProgressBar";
import { SettingModal } from "./SettingModal";

export const GlobalComponents = () => {
  return (
    <>
      <ToastProvider placement="top-center" toastProps={{ timeout: 2000 }} />
      {import.meta.env.DEV && <ReactQueryDevtools />}
      <ProgressBar />
      <SettingModal />
    </>
  );
};
