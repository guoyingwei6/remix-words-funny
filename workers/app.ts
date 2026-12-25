import { createRequestHandler } from "react-router";
import { handleAtlasMediaRequest } from "../app/.server/atlasMedia";

declare module "react-router" {
  export interface AppLoadContext {
    cloudflare: {
      env: Env;
      ctx: ExecutionContext;
    };
  }
}

const requestHandler = createRequestHandler(
  () => import("virtual:react-router/server-build"),
  import.meta.env.MODE,
);

export default {
  fetch(request, env, ctx) {
    if (new URL(request.url).pathname.startsWith("/atlas/")) {
      return handleAtlasMediaRequest(request, env, ctx);
    }
    return requestHandler(request, {
      cloudflare: { env, ctx },
    });
  },
} satisfies ExportedHandler<Env>;
