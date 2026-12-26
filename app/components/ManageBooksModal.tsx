import { useMutation } from "@tanstack/react-query";
import { useAtom, useSetAtom } from "jotai";
import { Check, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "react-router";
import {
  BOOK_CATEGORIES,
  type BookOrderFilter,
  getBookCategoryId,
  getShuffledTwinSlug,
  isShuffledBook,
  sortBooksNaturally,
} from "~/common/bookCatalog";
import { useProgress } from "~/common/progressContext";
import {
  isManageBooksModalOpenAtom,
  toastMessageAtom,
} from "~/common/store";
import { trpcClient } from "~/common/trpc";
import type { BookCategoryId, IBookItem } from "~/common/types";

export function ManageBooksModal() {
  const [open, setOpen] = useAtom(isManageBooksModalOpenAtom);
  const setToast = useSetAtom(toastMessageAtom);
  const { allBooks, starBooks, setStarBooksLocal } = useProgress();
  const { bookSlug = "" } = useParams<{ bookSlug: string }>();

  const [draftSet, setDraftSet] = useState<Set<string>>(() => new Set());
  const [activeCategory, setActiveCategory] = useState<BookCategoryId>(
    () => BOOK_CATEGORIES[0].id,
  );
  const [filterText, setFilterText] = useState("");
  const [orderFilter, setOrderFilter] = useState<BookOrderFilter>("all");
  const searchInputRef = useRef<HTMLInputElement>(null);
  const starBooksRef = useRef(starBooks);
  const bookSlugRef = useRef(bookSlug);
  starBooksRef.current = starBooks;
  bookSlugRef.current = bookSlug;

  const saveMutation = useMutation(
    trpcClient.action.setStarBooks.mutationOptions(),
  );

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur));
    }, 2400);
  };

  useEffect(() => {
    if (!open) return;
    setDraftSet(new Set(starBooksRef.current));
    setActiveCategory(getBookCategoryId(bookSlugRef.current));
    setFilterText("");
    setOrderFilter("all");
    window.setTimeout(() => searchInputRef.current?.focus(), 0);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.key !== "Escape") return;
      e.stopPropagation();
      if (saveMutation.isPending) return;
      setOpen(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, saveMutation.isPending, setOpen]);

  const booksByCategory = useMemo(() => {
    const map = new Map<BookCategoryId, IBookItem[]>();
    for (const cat of BOOK_CATEGORIES) {
      map.set(cat.id, []);
    }
    for (const book of allBooks) {
      const catId = getBookCategoryId(book.slug);
      const list = map.get(catId);
      if (list) list.push(book);
    }
    for (const cat of BOOK_CATEGORIES) {
      const list = map.get(cat.id) ?? [];
      map.set(cat.id, sortBooksNaturally(list));
    }
    return map;
  }, [allBooks]);

  const allSlugSet = useMemo(
    () => new Set(allBooks.map((b) => b.slug)),
    [allBooks],
  );

  const orderedAllBooks = useMemo(
    () =>
      BOOK_CATEGORIES.flatMap((cat) => booksByCategory.get(cat.id) ?? []),
    [booksByCategory],
  );

  const trimmedQuery = filterText.trim().toLowerCase();
  const isSearching = trimmedQuery.length > 0;

  const activeCategoryMeta =
    BOOK_CATEGORIES.find((cat) => cat.id === activeCategory) ??
    BOOK_CATEGORIES[0];

  const displayedBooks = useMemo(() => {
    const base = !isSearching
      ? (booksByCategory.get(activeCategory) ?? [])
      : orderedAllBooks.filter(
          (b) =>
            b.name.toLowerCase().includes(trimmedQuery) ||
            b.slug.toLowerCase().includes(trimmedQuery),
        );
    if (orderFilter === "shuffled") {
      return base.filter((b) => isShuffledBook(b.slug));
    }
    if (orderFilter === "ordered") {
      return base.filter((b) => !isShuffledBook(b.slug));
    }
    return base;
  }, [
    isSearching,
    booksByCategory,
    activeCategory,
    orderedAllBooks,
    trimmedQuery,
    orderFilter,
  ]);

  const allCategorySelected =
    displayedBooks.length > 0 &&
    displayedBooks.every((b) => draftSet.has(b.slug));

  const toggleBook = (slug: string) => {
    if (saveMutation.isPending) return;
    setDraftSet((prev) => {
      const next = new Set(prev);
      if (next.has(slug)) {
        next.delete(slug);
      } else {
        next.add(slug);
      }
      return next;
    });
  };

  const toggleCurrentCategoryAll = () => {
    if (saveMutation.isPending) return;
    setDraftSet((prev) => {
      const next = new Set(prev);
      if (allCategorySelected) {
        for (const book of displayedBooks) next.delete(book.slug);
      } else {
        for (const book of displayedBooks) next.add(book.slug);
      }
      return next;
    });
  };

  const handleSave = () => {
    const prevStarBooks = [...starBooks];
    const nextStarBooks: string[] = [];
    const seen = new Set<string>();

    for (const slug of prevStarBooks) {
      if (draftSet.has(slug) && !seen.has(slug)) {
        seen.add(slug);
        nextStarBooks.push(slug);
      }
    }
    for (const book of orderedAllBooks) {
      if (draftSet.has(book.slug) && !seen.has(book.slug)) {
        seen.add(book.slug);
        nextStarBooks.push(book.slug);
      }
    }

    setStarBooksLocal(nextStarBooks);
    saveMutation.mutate(
      { bookSlugs: nextStarBooks },
      {
        onSuccess: (res) => {
          setStarBooksLocal(res.starBooks);
          setOpen(false);
        },
        onError: () => {
          setStarBooksLocal(prevStarBooks);
          showToast("保存词书失败，已回滚");
        },
      },
    );
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="管理在学词书"
    >
      <div
        className="absolute inset-0"
        style={{ backgroundColor: "var(--scrim)" }}
        onClick={() => {
          if (!saveMutation.isPending) setOpen(false);
        }}
      />
      <div
        className="relative z-10 flex h-[min(640px,calc(100dvh-24px))] w-full max-w-[760px] flex-col overflow-hidden rounded-xl border sm:h-[min(620px,calc(100dvh-32px))]"
        style={{
          backgroundColor: "var(--surface)",
          borderColor: "var(--border-strong)",
          boxShadow: "var(--shadow-overlay)",
        }}
      >
        <div
          className="flex shrink-0 flex-wrap items-center gap-3 border-b px-4 py-3"
          style={{ borderColor: "var(--border)" }}
        >
          <h2 className="shrink-0 text-[18px] font-semibold tracking-[-0.015em]">
            管理在学词书
          </h2>

          <div
            className="wf-input-wrap order-3 flex h-9 w-full items-center gap-2 rounded-lg border px-2.5 sm:order-2 sm:flex-1"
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
              ref={searchInputRef}
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="搜索全部词书名称或代码"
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
                  searchInputRef.current?.focus();
                }}
              >
                <X size={14} strokeWidth={1.7} />
              </button>
            ) : null}
          </div>

          <button
            type="button"
            className="wf-icon-btn order-2 ml-auto sm:order-3 sm:ml-0"
            aria-label="关闭管理在学词书"
            disabled={saveMutation.isPending}
            onClick={() => {
              if (!saveMutation.isPending) setOpen(false);
            }}
          >
            <X size={18} strokeWidth={1.7} />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
          {!isSearching ? (
            <nav
              aria-label="词书分类"
              className="wf-no-scrollbar flex shrink-0 gap-1 overflow-x-auto border-b px-2 py-2 sm:w-[136px] sm:flex-col sm:overflow-x-visible sm:overflow-y-auto sm:border-r sm:border-b-0 sm:px-2 sm:py-2"
              style={{
                backgroundColor: "var(--bg)",
                borderColor: "var(--border)",
              }}
            >
              {BOOK_CATEGORIES.map((cat) => {
                const items = booksByCategory.get(cat.id) ?? [];
                const selectedInCat = items.reduce(
                  (acc, b) => (draftSet.has(b.slug) ? acc + 1 : acc),
                  0,
                );
                const isActive = cat.id === activeCategory;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => setActiveCategory(cat.id)}
                    className="flex h-8 shrink-0 cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 text-[13px] whitespace-nowrap transition-[background-color,color] duration-150 ease-[var(--ease-out)] sm:w-full"
                    style={{
                      backgroundColor: isActive
                        ? "var(--accent-soft)"
                        : "transparent",
                      color: isActive ? "var(--accent)" : "var(--fg)",
                      fontWeight: isActive ? 600 : 400,
                    }}
                  >
                    <span className="truncate">{cat.label}</span>
                    <span
                      className="wf-tabular text-[13px]"
                      style={{
                        color:
                          isActive || selectedInCat > 0
                            ? "var(--accent)"
                            : "var(--muted)",
                      }}
                    >
                      {selectedInCat > 0
                        ? `${selectedInCat}/${items.length}`
                        : items.length}
                    </span>
                  </button>
                );
              })}
            </nav>
          ) : null}

          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div
              className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b px-4 py-2.5"
              style={{ borderColor: "var(--border)" }}
            >
              <span className="min-w-0 truncate text-[15px] font-semibold">
                {isSearching ? "搜索结果" : activeCategoryMeta.label}
                <span
                  className="wf-tabular ml-2 text-[13px] font-normal"
                  style={{ color: "var(--muted)" }}
                >
                  {displayedBooks.length} 本
                </span>
              </span>

              <div className="flex flex-wrap items-center gap-2">
                <div
                  className="wf-segmented"
                  role="group"
                  aria-label="词书顺序筛选"
                >
                  {(
                    [
                      ["all", "全部"],
                      ["shuffled", "仅乱序"],
                      ["ordered", "仅正序"],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      className="px-2 sm:px-2.5"
                      aria-pressed={orderFilter === val}
                      onClick={() => setOrderFilter(val)}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {!isSearching && displayedBooks.length > 0 ? (
                  <button
                    type="button"
                    className="wf-btn wf-btn-ghost h-8 px-2"
                    onClick={toggleCurrentCategoryAll}
                  >
                    {allCategorySelected ? "取消本类" : "全选本类"}
                  </button>
                ) : null}
              </div>
            </div>

            <div className="wf-scroll flex-1">
              {displayedBooks.length === 0 ? (
                <div
                  className="px-4 py-12 text-center text-[15px]"
                  style={{ color: "var(--muted)" }}
                >
                  没有匹配的词书
                </div>
              ) : (
                <ul>
                  {displayedBooks.map((book) => {
                    const checked = draftSet.has(book.slug);
                    const shuffled = isShuffledBook(book.slug);
                    const twinSlug = shuffled
                      ? null
                      : getShuffledTwinSlug(book.slug);
                    const showOrderedBadge =
                      !shuffled &&
                      twinSlug !== null &&
                      allSlugSet.has(twinSlug) &&
                      !book.name.includes("正序");
                    return (
                      <li
                        key={book.slug}
                        className="border-b"
                        style={{ borderColor: "var(--border)" }}
                      >
                        <div
                          role="checkbox"
                          aria-checked={checked}
                          tabIndex={0}
                          onClick={() => toggleBook(book.slug)}
                          onKeyDown={(e) => {
                            if (e.key === " " || e.key === "Enter") {
                              e.preventDefault();
                              toggleBook(book.slug);
                            }
                          }}
                          className={`wf-row-interactive flex cursor-pointer items-center gap-3 px-4 py-2.5 ${checked ? "wf-row-selected" : ""}`}
                        >
                          <img
                            src={book.cover || `/books/${book.slug}.webp`}
                            alt=""
                            width={32}
                            height={48}
                            loading="lazy"
                            decoding="async"
                            className="h-12 w-8 shrink-0 rounded-[3px] object-cover"
                            style={{ backgroundColor: "var(--surface-subtle)" }}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex min-w-0 items-center gap-1.5">
                              <span
                                className="truncate text-[15px] font-medium"
                                style={{
                                  color: checked ? "var(--accent)" : "var(--fg)",
                                }}
                              >
                                {book.name}
                              </span>
                              {shuffled ? (
                                <span className="wf-order-badge wf-order-badge-shuffled">
                                  乱序
                                </span>
                              ) : showOrderedBadge ? (
                                <span className="wf-order-badge wf-order-badge-ordered">
                                  正序
                                </span>
                              ) : null}
                            </div>
                            <div
                              className="wf-tabular mt-0.5 text-[13px]"
                              style={{ color: "var(--muted)" }}
                            >
                              {book.doneCount} / {book.wordsCount}
                            </div>
                          </div>
                          <span
                            aria-hidden="true"
                            className={`wf-checkbox ${checked ? "wf-checkbox-checked" : ""}`}
                          >
                            {checked ? (
                              <Check size={14} strokeWidth={2.5} />
                            ) : null}
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </div>

        <div
          className="flex shrink-0 items-center justify-between gap-3 border-t px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
          style={{
            backgroundColor: "var(--surface)",
            borderColor: "var(--border)",
          }}
        >
          <span
            className="wf-tabular text-[13px]"
            style={{ color: "var(--muted)" }}
          >
            已选 {draftSet.size} 本在学词书
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="wf-btn h-9 px-3.5"
              disabled={saveMutation.isPending}
              onClick={() => {
                if (!saveMutation.isPending) setOpen(false);
              }}
            >
              取消
            </button>
            <button
              type="button"
              className="wf-btn wf-btn-primary h-9 px-4"
              disabled={saveMutation.isPending}
              onClick={handleSave}
            >
              {saveMutation.isPending ? "保存中" : "保存"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
