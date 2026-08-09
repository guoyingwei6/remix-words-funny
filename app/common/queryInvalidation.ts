import type { QueryClient } from "@tanstack/react-query";
import { trpcClient } from "./trpc";

/**
 * A progress mutation affects every view of the same word, both filtered
 * lists, and the calendar. Invalidating by tRPC path keeps input-specific
 * infinite queries in sync without relying on fragile hand-written keys.
 */
export const invalidateStudyProgressQueries = async (
  queryClient: QueryClient,
) => {
  await Promise.all([
    queryClient.invalidateQueries(
      trpcClient.loader.getIsWordDone.pathFilter(),
    ),
    queryClient.invalidateQueries(
      trpcClient.loader.getWordsOfBook.pathFilter(),
    ),
    queryClient.invalidateQueries(
      trpcClient.loader.getDoneWordsOfBook.pathFilter(),
    ),
    queryClient.invalidateQueries(
      trpcClient.loader.getUnDoneWordsOfBook.pathFilter(),
    ),
    queryClient.invalidateQueries(
      trpcClient.loader.getStudyCalendar.pathFilter(),
    ),
  ]);
};
