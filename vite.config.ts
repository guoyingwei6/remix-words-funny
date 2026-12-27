import { cloudflare } from "@cloudflare/vite-plugin";
import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";
import tsconfigPaths from "vite-tsconfig-paths";

export default defineConfig({
  server: { port: 3001, strictPort: true },
  plugins: [
    cloudflare({ viteEnvironment: { name: "ssr" } }),
    {
      // @react-router/dev spins up an internal viteChildCompiler via createServer()
      // (so env.command is always "serve", even during `react-router build`) and
      // strips configureServer from every plugin (leaving CloudflareDevEnvironment
      // without a Miniflare WebSocket). Detect it via cacheDir and disable SSR dep
      // discovery so cached `.vite-child-compiler` metadata in Cloudflare Workers
      // Builds never triggers a hot full-reload (`AssertionError: The WebSocket is undefined`).
      name: "wf-disable-ssr-dep-discovery-on-build",
      config(userConfig) {
        if (userConfig.cacheDir === "node_modules/.vite-child-compiler") {
          return {
            environments: {
              ssr: {
                optimizeDeps: {
                  noDiscovery: true,
                },
              },
            },
          };
        }
      },
    },
    tailwindcss(),
    reactRouter(),
    tsconfigPaths(),
  ],
  // React Router's SSR plugin reads the client manifest from
  // `<build.outDir>/client/.vite/manifest.json`.  The Cloudflare plugin uses
  // the same base directory for its client and Worker environments; setting
  // it explicitly keeps both plugins on `build/` instead of the Cloudflare
  // default `dist/`.
  build: {
    outDir: "build",
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return;
          if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) {
            return "vendor-react";
          }
          if (id.includes("node_modules/react-router")) {
            return "vendor-router";
          }
          if (
            id.includes("node_modules/@tanstack/react-query") ||
            id.includes("node_modules/@trpc/")
          ) {
            return "vendor-query";
          }
        },
      },
    },
  },
});
