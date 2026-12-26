import { createContext, useContext } from "react";
import type { IBookItem, IBooksWithProgress } from "~/common/types";

export type ProgressDelta = {
  bookSlugs: string[];
  doneDelta: number;
  reviewDelta: number;
  dueDelta: number;
  todayDoneDelta?: number;
};

export type ProgressContextValue = {
  allBooks: IBookItem[];
  starBooks: string[];
  totalDone: number;
  totalDue: number;
  totalReview: number;
  todayDone: number;
  adjustBookDone: (bookSlug: string, delta: number) => void;
  applyLocalProgressDelta: (delta: ProgressDelta) => void;
  toggleStarBookLocal: (bookSlug: string, starred: boolean) => void;
  setStarBooksLocal: (bookSlugs: string[]) => void;
  syncProgressFromServer: (data: IBooksWithProgress) => void;
};

export const ProgressContext = createContext<ProgressContextValue>({
  allBooks: [],
  starBooks: [],
  totalDone: 0,
  totalDue: 0,
  totalReview: 0,
  todayDone: 0,
  adjustBookDone: () => {},
  applyLocalProgressDelta: () => {},
  toggleStarBookLocal: () => {},
  setStarBooksLocal: () => {},
  syncProgressFromServer: () => {},
});

export function useProgress() {
  return useContext(ProgressContext);
}
