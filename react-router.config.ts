import type { Config } from "@react-router/dev/config";

export default {
  ssr: true,
  future: {
    unstable_subResourceIntegrity: true,
    // Keep the v7 request context shape used by the Worker entry and route
    // loaders.  Opting in here would require RouterContextProvider plumbing.
    v8_middleware: false,
    // @cloudflare/vite-plugin names its Worker environment `ssr`, while
    // React Router's legacy build API expects `server`.  The v8 Vite
    // environment API reads the actual environment output (`build/ssr`) and
    // keeps the two plugins on the same manifest path.
    v8_viteEnvironmentApi: true,
  },
} satisfies Config;
