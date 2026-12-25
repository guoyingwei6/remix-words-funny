import { createContext, useContext } from "react";
import type { IBookItem, IBooksWithProgress } from "~/common/types";

export type ProgressContextValue = {
  allBooks: IBookItem[];
  starBooks: string[];
  totalDone: number;
  totalDue: number;
  totalReview: number;
  adjustBookDone: (bookSlug: string, delta: number) => void;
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
  adjustBookDone: () => {},
  toggleStarBookLocal: () => {},
  setStarBooksLocal: () => {},
  syncProgressFromServer: () => {},
});

export function useProgress() {
  return useContext(ProgressContext);
}
