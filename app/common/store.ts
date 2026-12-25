import { atom } from "jotai";
import {
  ListTabType,
  type DueScope,
  type ISearchScope,
  type ViewMode,
} from "./types";

export const isBooksDrawerOpenAtom = atom(false);
export const isManageBooksModalOpenAtom = atom(false);
export const isWordDrawerOpenAtom = atom(false);
export const isSearchOpenAtom = atom(false);
export const isStatsModalOpenAtom = atom(false);
export const listTabAtom = atom<ListTabType>(ListTabType.ALL);
export const dueScopeAtom = atom<DueScope>("book");
export const viewModeAtom = atom<ViewMode>("list");
export const hideMeaningAtom = atom(false);
export const searchWordAtom = atom("");
export const searchScopeAtom = atom<ISearchScope>("book");
export const wordDetailSlugAtom = atom("");
export const toastMessageAtom = atom<string | null>(null);
export const lightboxImageAtom = atom<{ url: string; word: string } | null>(
  null,
);
