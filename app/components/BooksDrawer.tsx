import { useMutation } from "@tanstack/react-query";
import { useAtom, useSetAtom } from "jotai";
import { Search, Star, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { href, Link, useParams } from "react-router";
import { sortBooksNaturally } from "~/common/bookCatalog";
import { useProgress } from "~/common/progressContext";
import {
  isBooksDrawerOpenAtom,
  isManageBooksModalOpenAtom,
  isSearchOpenAtom,
  listTabAtom,
  searchWordAtom,
  toastMessageAtom,
  wordDetailSlugAtom,
} from "~/common/store";
import { trpcClient } from "~/common/trpc";
import { ListTabType, type IBookItem } from "~/common/types";

export function BooksDrawer() {
  const [open, setOpen] = useAtom(isBooksDrawerOpenAtom);
  const [isManageOpen, setIsManageOpen] = useAtom(isManageBooksModalOpenAtom);
  const setToast = useSetAtom(toastMessageAtom);
  const { allBooks, starBooks, toggleStarBookLocal, setStarBooksLocal } =
    useProgress();
  const { bookSlug = "" } = useParams<{ bookSlug: string }>();
  const setSearchWord = useSetAtom(searchWordAtom);
  const setIsSearchOpen = useSetAtom(isSearchOpenAtom);
  const setWordDetailSlug = useSetAtom(wordDetailSlugAtom);
  const setListTab = useSetAtom(listTabAtom);

  const [filterText, setFilterText] = useState("");
  const filterInputRef = useRef<HTMLInputElement>(null);
  const starBooksRef = useRef(starBooks);
  const removedIndexRef = useRef<Map<string, number>>(new Map());
  starBooksRef.current = starBooks;

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur));
    }, 2200);
  };

  const starMutation = useMutation(
    trpcClient.action.starBook.mutationOptions({
      onError: (_err, vars) => {
        const next = starBooksRef.current.filter((s) => s !== vars.bookSlug);
        starBooksRef.current = next;
        toggleStarBookLocal(vars.bookSlug, false);
        showToast("更新在学词书失败，已回滚");
      },
    }),
  );
  const unStarMutation = useMutation(
    trpcClient.action.unStarBook.mutationOptions({
      onSuccess: (_data, vars) => {
        removedIndexRef.current.delete(vars.bookSlug);
      },
      onError: (_err, vars) => {
        const cur = starBooksRef.current;
        if (!cur.includes(vars.bookSlug)) {
          const savedIdx = removedIndexRef.current.get(vars.bookSlug);
          const idx =
            savedIdx === undefined
              ? cur.length
              : Math.max(0, Math.min(savedIdx, cur.length));
          const restored = [
            ...cur.slice(0, idx),
            vars.bookSlug,
            ...cur.slice(idx),
          ];
          starBooksRef.current = restored;
          setStarBooksLocal(restored);
        }
        removedIndexRef.current.delete(vars.bookSlug);
        showToast("更新在学词书失败，已回滚");
      },
    }),
  );

  useEffect(() => {
    if (!open || isManageOpen) return;
    window.setTimeout(() => filterInputRef.current?.focus(), 0);
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, isManageOpen, setOpen]);

  const starredSet = useMemo(() => new Set(starBooks), [starBooks]);
  const bookMap = useMemo(
    () => new Map(allBooks.map((b) => [b.slug, b])),
    [allBooks],
  );

  const trimmedQuery = filterText.trim().toLowerCase();
  const isSearching = trimmedQuery.length > 0;

  const currentUnstarredBook = useMemo(() => {
    if (isSearching || !bookSlug || starredSet.has(bookSlug)) return null;
    return bookMap.get(bookSlug) ?? null;
  }, [isSearching, bookSlug, starredSet, bookMap]);

  const starredList = useMemo(() => {
    const out: IBookItem[] = [];
    for (const slug of starBooks) {
      const book = bookMap.get(slug);
      if (book) out.push(book);
    }
    return out;
  }, [starBooks, bookMap]);

  const searchResults = useMemo(() => {
    if (!isSearching) return [];
    const matchedStarred = starredList.filter(
      (b) =>
        b.name.toLowerCase().includes(trimmedQuery) ||
        b.slug.toLowerCase().includes(trimmedQuery),
    );
    const matchedOthers = sortBooksNaturally(
      allBooks.filter(
        (b) =>
          !starredSet.has(b.slug) &&
          (b.name.toLowerCase().includes(trimmedQuery) ||
            b.slug.toLowerCase().includes(trimmedQuery)),
      ),
    );
    return [...matchedStarred, ...matchedOthers];
  }, [isSearching, starredList, allBooks, starredSet, trimmedQuery]);

  if (!open) return null;

  const renderBookRow = (book: IBookItem, isCurrentBrowsing = false) => {
    const isActive = book.slug === bookSlug;
    const isStarred = starredSet.has(book.slug);
    const pct =
      book.wordsCount > 0
        ? Math.min(100, (book.doneCount / book.wordsCount) * 100)
        : 0;
    return (
      <li
        key={book.slug}
        className={`wf-row-interactive flex items-center gap-3 border-b px-4 py-2.5 ${isActive ? "wf-row-selected" : ""}`}
        style={{ borderColor: "var(--border)" }}
      >
        <Link
          to={href("/:bookSlug/words", { bookSlug: book.slug })}
          className="flex min-w-0 flex-1 items-center gap-3"
          onClick={() => {
            setSearchWord("");
            setIsSearchOpen(false);
            setWordDetailSlug("");
            setListTab(ListTabType.ALL);
            setOpen(false);
          }}
        >
          <img
            src={book.cover || `/books/${book.slug}.webp`}
            alt=""
            width={34}
            height={52}
            loading="lazy"
            decoding="async"
            className="h-[52px] w-[34px] shrink-0 rounded-[3px] object-cover"
            style={{ backgroundColor: "var(--surface-subtle)" }}
          />
          <div className="min-w-0 flex-1">
            <div
              className="truncate text-[15px] font-medium"
              style={{ color: isActive ? "var(--accent)" : "var(--fg)" }}
            >
              {book.name}
            </div>
            <div
              className="wf-tabular mt-0.5 flex items-center gap-2 text-[13px]"
              style={{ color: "var(--muted)" }}
            >
              <span>
                {book.doneCount} / {book.wordsCount}
              </span>
              {pct > 0 ? <span>{pct.toFixed(1)}%</span> : null}
              {isCurrentBrowsing ? <span>当前浏览</span> : null}
            </div>
            <div
              className="mt-1.5 h-[3px] w-full overflow-hidden rounded-full"
              style={{ backgroundColor: "var(--surface-subtle)" }}
            >
              <div
                className="h-full transition-[width] duration-200 ease-[var(--ease-out)]"
                style={{
                  width: `${pct}%`,
                  backgroundColor: "var(--accent)",
                }}
              />
            </div>
          </div>
        </Link>

        <button
          type="button"
          className="wf-icon-btn"
          aria-label={isStarred ? `取消在学 ${book.name}` : `加入在学 ${book.name}`}
          onClick={() => {
            const next = !isStarred;
            if (next) {
              const updated = [
                book.slug,
                ...starBooksRef.current.filter((s) => s !== book.slug),
              ];
              starBooksRef.current = updated;
              toggleStarBookLocal(book.slug, true);
              starMutation.mutate({ bookSlug: book.slug });
            } else {
              const idx = starBooksRef.current.indexOf(book.slug);
              if (idx >= 0) removedIndexRef.current.set(book.slug, idx);
              const updated = starBooksRef.current.filter(
                (s) => s !== book.slug,
              );
              starBooksRef.current = updated;
              toggleStarBookLocal(book.slug, false);
              unStarMutation.mutate({ bookSlug: book.slug });
            }
          }}
        >
          <Star
            size={16}
            strokeWidth={1.7}
            fill={isStarred ? "var(--warn)" : "none"}
            color={isStarred ? "var(--warn)" : "var(--muted)"}
          />
        </button>
      </li>
    );
  };

  return (
    <div
      className="fixed inset-0 z-40 flex"
      role="dialog"
      aria-modal="true"
      aria-label="我的词书"
    >
      <div
        className="absolute inset-0"
        style={{ backgroundColor: "var(--scrim)" }}
        onClick={() => setOpen(false)}
      />
      <aside
        className="relative z-10 flex h-full w-full max-w-[400px] flex-col border-r"
        style={{
          backgroundColor: "var(--surface)",
          borderColor: "var(--border)",
          boxShadow: "var(--shadow-overlay)",
        }}
      >
        <div
          className="flex h-14 shrink-0 items-center justify-between gap-2 border-b px-4"
          style={{ borderColor: "var(--border)" }}
        >
          <h2 className="truncate text-[18px] font-semibold tracking-[-0.015em]">
            我的词书
            <span
              className="wf-tabular ml-2 text-[13px] font-normal"
              style={{ color: "var(--muted)" }}
            >
              {isSearching ? `${searchResults.length} 本` : `${starredList.length} 本`}
            </span>
          </h2>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              className="wf-btn h-8 px-2.5"
              onClick={() => setIsManageOpen(true)}
            >
              管理词书
            </button>
            <button
              type="button"
              className="wf-icon-btn"
              aria-label="关闭我的词书"
              onClick={() => setOpen(false)}
            >
              <X size={18} strokeWidth={1.7} />
            </button>
          </div>
        </div>

        <div
          className="shrink-0 border-b px-4 py-3"
          style={{ borderColor: "var(--border)" }}
        >
          <div
            className="wf-input-wrap flex h-9 items-center gap-2 rounded-lg border px-2.5"
            style={{
              backgroundColor: "var(--bg)",
              borderColor: "var(--border-strong)",
            }}
          >
            <Search
              size={15}
              strokeWidth={1.7}
              style={{ color: "var(--muted)" }}
              aria-hidden="true"
            />
            <input
              ref={filterInputRef}
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="搜索全部词书快速跳转"
              className="w-full min-w-0 bg-transparent text-[13px] outline-none"
              style={{ color: "var(--fg)" }}
              aria-label="搜索全部词书"
            />
            {filterText ? (
              <button
                type="button"
                className="wf-icon-btn h-6 w-6"
                aria-label="清空搜索"
                onClick={() => {
                  setFilterText("");
                  filterInputRef.current?.focus();
                }}
              >
                <X size={14} strokeWidth={1.7} />
              </button>
            ) : null}
          </div>
        </div>

        <div className="wf-scroll flex-1 pb-[env(safe-area-inset-bottom)]">
          {isSearching ? (
            searchResults.length === 0 ? (
              <div
                className="px-4 py-12 text-center text-[15px]"
                style={{ color: "var(--muted)" }}
              >
                没有匹配的词书
              </div>
            ) : (
              <ul>{searchResults.map((book) => renderBookRow(book))}</ul>
            )
          ) : (
            <>
              {currentUnstarredBook || starredList.length > 0 ? (
                <ul>
                  {currentUnstarredBook
                    ? renderBookRow(currentUnstarredBook, true)
                    : null}
                  {starredList.map((book) => renderBookRow(book))}
                </ul>
              ) : null}

              {starredList.length === 0 ? (
                <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
                  <p className="text-[15px]" style={{ color: "var(--muted)" }}>
                    尚未添加在学词书
                  </p>
                  <button
                    type="button"
                    className="wf-btn wf-btn-primary h-9 px-4"
                    onClick={() => setIsManageOpen(true)}
                  >
                    管理词书
                  </button>
                </div>
              ) : null}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
