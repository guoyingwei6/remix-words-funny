interface Env {
  DB: D1Database;
  ATLAS_BUCKET: R2Bucket;
}

declare module "virtual:react-router/server-build" {
  const build: import("react-router").ServerBuild;
  export = build;
}
