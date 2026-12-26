import { QueryClientProvider } from "@tanstack/react-query";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  isRouteErrorResponse,
  Links,
  Outlet,
  Scripts,
  ScrollRestoration,
  type LinksFunction,
} from "react-router";
import { getBooksWithProgress } from "~/.server/queries";
import { ProgressContext, type ProgressDelta } from "~/common/progressContext";
import { getQueryClient } from "~/common/queryClient";
import type { IBookItem, IBooksWithProgress } from "~/common/types";
import globalStyle from "~/styles/global.css?url";
import type { Route } from "./+types/root";

export const links: LinksFunction = () => [
  { rel: "stylesheet", href: globalStyle },
  {
    rel: "preload",
    href: "/fonts/merriweather-latin-700-normal.woff2",
    as: "font",
    type: "font/woff2",
    crossOrigin: "anonymous",
  },
  {
    rel: "preload",
    href: "/fonts/schibsted-grotesk-latin.woff2",
    as: "font",
    type: "font/woff2",
    crossOrigin: "anonymous",
  },
];

export const loader = async ({ context }: Route.LoaderArgs) => {
  return getBooksWithProgress(context.cloudflare.db, context.cloudflare.ctx);
};

const THEME_INIT_SCRIPT = `(function(){try{var p=localStorage.getItem("wf_theme")||"system";var d=p==="dark"||(p==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",d);document.documentElement.dataset.themePref=p;}catch(e){}})();`;

export function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="description" content="个人英语词汇学习与高效背词工作台。" />
        <link rel="icon" type="image/svg+xml" href="/favicon.svg?v=2" />
        <link rel="alternate icon" href="/favicon.ico" />
        <Links />
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <title>WordsFunny</title>
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App({ loaderData }: Route.ComponentProps) {
  const [queryClient] = useState(() => getQueryClient());
  const [allBooks, setAllBooks] = useState<IBookItem[]>(loaderData.allBooks);
  const [starBooks, setStarBooks] = useState<string[]>(loaderData.starBooks);
  const [totalDone, setTotalDone] = useState<number>(loaderData.totalDone);
  const [totalDue, setTotalDue] = useState<number>(loaderData.totalDue);
  const [totalReview, setTotalReview] = useState<number>(loaderData.totalReview);
  const [todayDone, setTodayDone] = useState<number>(loaderData.todayDone);

  useEffect(() => {
    setAllBooks(loaderData.allBooks);
    setStarBooks(loaderData.starBooks);
    setTotalDone(loaderData.totalDone);
    setTotalDue(loaderData.totalDue);
    setTotalReview(loaderData.totalReview);
    setTodayDone(loaderData.todayDone);
  }, [loaderData]);

  const syncProgressFromServer = useCallback((data: IBooksWithProgress) => {
    setAllBooks(data.allBooks);
    setStarBooks(data.starBooks);
    setTotalDone(data.totalDone);
    setTotalDue(data.totalDue);
    setTotalReview(data.totalReview);
    setTodayDone(data.todayDone);
  }, []);

  const adjustBookDone = useCallback((bookSlug: string, delta: number) => {
    if (!delta) return;
    setAllBooks((prev) =>
      prev.map((b) =>
        b.slug === bookSlug
          ? { ...b, doneCount: Math.max(0, Math.min(b.wordsCount, b.doneCount + delta)) }
          : b,
      ),
    );
    setTotalDone((prev) => Math.max(0, prev + delta));
  }, []);

  const applyLocalProgressDelta = useCallback((delta: ProgressDelta) => {
    const todayDoneDelta = delta.todayDoneDelta ?? 0;
    if (!delta.doneDelta && !delta.reviewDelta && !delta.dueDelta && !todayDoneDelta) return;
    const slugSet = new Set(delta.bookSlugs);
    if (slugSet.size > 0 && (delta.doneDelta || delta.reviewDelta || delta.dueDelta)) {
      setAllBooks((prev) =>
        prev.map((b) =>
          slugSet.has(b.slug)
            ? {
                ...b,
                doneCount: Math.max(
                  0,
                  Math.min(b.wordsCount, b.doneCount + delta.doneDelta),
                ),
                reviewCount: Math.max(
                  0,
                  Math.min(b.wordsCount, b.reviewCount + delta.reviewDelta),
                ),
                dueCount: Math.max(
                  0,
                  Math.min(b.wordsCount, b.dueCount + delta.dueDelta),
                ),
              }
            : b,
        ),
      );
    }
    if (delta.doneDelta) {
      setTotalDone((prev) => Math.max(0, prev + delta.doneDelta));
    }
    if (delta.reviewDelta) {
      setTotalReview((prev) => Math.max(0, prev + delta.reviewDelta));
    }
    if (delta.dueDelta) {
      setTotalDue((prev) => Math.max(0, prev + delta.dueDelta));
    }
    if (todayDoneDelta) {
      setTodayDone((prev) => Math.max(0, prev + todayDoneDelta));
    }
  }, []);

  const toggleStarBookLocal = useCallback((bookSlug: string, starred: boolean) => {
    setStarBooks((prev) => {
      const rest = prev.filter((s) => s !== bookSlug);
      return starred ? [bookSlug, ...rest] : rest;
    });
  }, []);

  const setStarBooksLocal = useCallback((bookSlugs: string[]) => {
    setStarBooks(bookSlugs);
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <ProgressContext.Provider
        value={{
          allBooks,
          starBooks,
          totalDone,
          totalDue,
          totalReview,
          todayDone,
          adjustBookDone,
          applyLocalProgressDelta,
          toggleStarBookLocal,
          setStarBooksLocal,
          syncProgressFromServer,
        }}
      >
        <Outlet />
      </ProgressContext.Provider>
    </QueryClientProvider>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  let message = "页面加载出错";
  let details = "服务暂时无法响应，请稍后刷新重试。";
  if (isRouteErrorResponse(error)) {
    message = error.status === 404 ? "页面不存在" : `出错了 (${error.status})`;
    details =
      error.status === 404
        ? "未找到对应词书或页面，请返回首页继续学习。"
        : error.statusText || details;
  } else if (import.meta.env.DEV && error instanceof Error) {
    details = error.message;
  }

  return (
    <main
      className="wf-app-shell flex items-center justify-center p-6"
      style={{ backgroundColor: "var(--bg)", color: "var(--fg)" }}
    >
      <div
        className="w-full max-w-md rounded-xl border p-6"
        style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}
      >
        <h1 className="text-lg font-semibold">{message}</h1>
        <p className="mt-2 text-sm" style={{ color: "var(--muted)" }}>
          {details}
        </p>
        <a href="/" className="wf-btn wf-btn-primary mt-5">
          返回词书
        </a>
      </div>
    </main>
  );
}
