import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { createTRPCContext } from "~/.server/common/trpc";
import { appRouter } from "~/.server/router";
import type { Route } from "./+types/trpc.$trpc";

const handleRequest = (args: Route.LoaderArgs | Route.ActionArgs) => {
  return fetchRequestHandler({
    endpoint: "/trpc",
    req: args.request,
    router: appRouter,
    createContext: (ctx) =>
      createTRPCContext(
        ctx,
        args.context.cloudflare.db,
        args.context.cloudflare.ctx,
      ),
  });
};

export const loader = (args: Route.LoaderArgs) => handleRequest(args);
export const action = (args: Route.ActionArgs) => handleRequest(args);
