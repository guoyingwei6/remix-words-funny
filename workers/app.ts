import { createRequestHandler } from "react-router";
import { handleAtlasMediaRequest } from "../app/.server/atlasMedia";
import {
  attachD1BookmarkCookie,
  createD1Session,
} from "../app/.server/d1Session";

declare module "react-router" {
  export interface AppLoadContext {
    cloudflare: {
      env: Env;
      ctx: ExecutionContext;
      db: D1DatabaseSession;
    };
  }
}

const requestHandler = createRequestHandler(
  () => import("virtual:react-router/server-build"),
  import.meta.env.MODE,
);

export default {
  async fetch(request, env, ctx) {
    if (new URL(request.url).pathname.startsWith("/atlas/")) {
      return handleAtlasMediaRequest(request, env, ctx);
    }
    const { db, inputBookmark } = createD1Session(env, request);
    const response = await requestHandler(request, {
      cloudflare: { env, ctx, db },
    });
    return attachD1BookmarkCookie(request, response, db, inputBookmark);
  },
} satisfies ExportedHandler<Env>;
