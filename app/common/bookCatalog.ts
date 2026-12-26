import type { BookCategoryId } from "./types";

export const BOOK_CATEGORIES: ReadonlyArray<{
  id: BookCategoryId;
  label: string;
  match: (slug: string) => boolean;
}> = [
  { id: "ielts", label: "雅思", match: (s) => s.startsWith("IELTS") },
  { id: "toefl", label: "托福", match: (s) => s.startsWith("TOEFL") },
  { id: "kaoyan", label: "考研", match: (s) => s.startsWith("KaoYan") },
  { id: "cet6", label: "六级", match: (s) => s.startsWith("CET6") },
  { id: "cet4", label: "四级", match: (s) => s.startsWith("CET4") },
  { id: "gre", label: "GRE", match: (s) => s.startsWith("GRE") },
  { id: "gmat", label: "GMAT", match: (s) => s.startsWith("GMAT") },
  { id: "sat", label: "SAT", match: (s) => s.startsWith("SAT") },
  { id: "tem8", label: "专八", match: (s) => s.startsWith("Level8") },
  { id: "tem4", label: "专四", match: (s) => s.startsWith("Level4") },
  { id: "business", label: "商务", match: (s) => s.startsWith("BEC") },
  { id: "senior", label: "高中", match: (s) => s.includes("GaoZhong") },
  { id: "junior", label: "初中", match: (s) => s.includes("ChuZhong") },
  { id: "primary", label: "小学", match: (s) => s.includes("XiaoXue") },
];

export type BookOrderFilter = "all" | "shuffled" | "ordered";

const SHUFFLED_BOOK_RE = /^[A-Za-z0-9]+luan_\d+$/;
const ORDERED_BOOK_RE = /^([A-Za-z0-9]+)_(\d+)$/;

export function isShuffledBook(slug: string): boolean {
  return SHUFFLED_BOOK_RE.test(slug);
}

export function getShuffledTwinSlug(slug: string): string | null {
  if (slug.includes("luan_")) return null;
  const match = ORDERED_BOOK_RE.exec(slug);
  return match ? `${match[1]}luan_${match[2]}` : null;
}

export function getBookCategoryId(slug: string): BookCategoryId {
  return BOOK_CATEGORIES.find((cat) => cat.match(slug))?.id ?? "senior";
}

export function sortBooksNaturally<T extends { slug: string }>(books: T[]): T[] {
  return [...books].sort((a, b) =>
    a.slug.localeCompare(b.slug, undefined, { numeric: true }),
  );
}
