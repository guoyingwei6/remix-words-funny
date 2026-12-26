import { useAtomValue } from "jotai";
import { toastMessageAtom } from "~/common/store";

export function ToastBar() {
  const message = useAtomValue(toastMessageAtom);
  if (!message) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-[calc(env(safe-area-inset-bottom)+72px)] left-1/2 z-50 max-w-[calc(100vw-32px)] -translate-x-1/2 rounded-lg px-4 py-2 text-center text-[13px] font-medium min-[640px]:bottom-6"
      style={{
        backgroundColor: "var(--fg)",
        color: "var(--bg)",
        boxShadow: "var(--shadow-overlay)",
      }}
    >
      {message}
    </div>
  );
}
