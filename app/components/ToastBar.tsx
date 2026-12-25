import { useAtomValue } from "jotai";
import { toastMessageAtom } from "~/common/store";

export function ToastBar() {
  const message = useAtomValue(toastMessageAtom);
  if (!message) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-lg px-4 py-2 text-[13px] font-medium"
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
