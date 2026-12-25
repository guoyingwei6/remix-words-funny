import { SearchX } from "lucide-react";

export default function PageNotFound() {
  return (
    <div
      className="flex h-screen w-screen flex-col items-center justify-center gap-3 p-6"
      style={{ backgroundColor: "var(--bg)", color: "var(--muted)" }}
    >
      <SearchX size={48} strokeWidth={1.4} />
      <p className="text-[15px]">页面不存在</p>
      <a href="/" className="wf-btn">
        返回词书
      </a>
    </div>
  );
}
