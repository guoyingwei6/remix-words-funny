import { initTRPC } from "@trpc/server";
import type { FetchCreateContextFnOptions } from "@trpc/server/adapters/fetch";

export const createTRPCContext = (
  _ctx: FetchCreateContextFnOptions,
  db: D1DatabaseSession,
  executionCtx?: ExecutionContext,
) => ({
  d1: db,
  executionCtx,
});

export type Context = ReturnType<typeof createTRPCContext>;

export const t = initTRPC.context<Context>().create();

export const p = {
  public: t.procedure,
};
