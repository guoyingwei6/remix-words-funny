import { createTRPCClient, httpBatchLink } from "@trpc/client";
import { createTRPCOptionsProxy } from "@trpc/tanstack-react-query";
import SuperJSON from "superjson";
import { AppRouter } from "~/.server/router";
import { queryClient } from "./queryClient";

export const trpcClient = createTRPCOptionsProxy<AppRouter>({
  queryClient,
  client: createTRPCClient<AppRouter>({
    links: [
      httpBatchLink({
        url: "/trpc",
        transformer: SuperJSON,
      }),
    ],
  }),
});
