/**
 * Front-end contracts deliberately avoid importing the server database schema.
 * This keeps the browser bundle independent from Drizzle/Workers bindings and
 * lets the data importer swap PostgreSQL records for D1 records safely.
 */

export type IBookItem = {
  id: number | string;
  slug: string;
  cover?: string | null;
  name: string;
  wordsCount: number;
};

export type IPageWordsParams = { bookSlug: string };

export type IWord = {
  id: number | string;
  bookSlug: string;
  slug: string;
  word: string;
  usPronounce?: string | null;
  ukPronounce?: string | null;
  remember?: string | null;
};

export type IBook = Pick<IBookItem, "slug" | "name"> & {
  id?: number | string;
  cover?: string | null;
};

export type IWordItem = {
  Book?: IBook | null;
  Word: IWord;
};

export enum ListTabType {
  ALL = "ALL",
  DONE = "DONE",
  UNDONE = "UNDONE",
}
