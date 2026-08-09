import { cloudflare } from "@cloudflare/vite-plugin";
import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";
import tsconfigPaths from "vite-tsconfig-paths";

export default defineConfig({
  server: { port: 3001, strictPort: true },
  plugins: [
    cloudflare({ viteEnvironment: { name: "ssr" } }),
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
          if (id.includes("node_modules")) {
            // split large chunk
            const names = [
              "react-router",
              "react-dom",
              "react-hook-form",
              "react",
              "chance",
              "zod",
              "tailwind-merge",
            ];
            for (const name of names) {
              if (id.includes(name)) return `vendor-${name}`;
            }
            return null;
          }
        },
      },
    },
  },
});
