import { initTRPC } from "@trpc/server";
import type { FetchCreateContextFnOptions } from "@trpc/server/adapters/fetch";
import SuperJSON from "superjson";
import { getDb } from "../db";

export const createTRPCContext = (
  _ctx: FetchCreateContextFnOptions,
  env: Env,
) => ({
  db: getDb(env.DB),
});

export type Context = Awaited<ReturnType<typeof createTRPCContext>>;

export const t = initTRPC.context<Context>().create({
  transformer: SuperJSON,
});

export const p = {
  public: t.procedure,
};
