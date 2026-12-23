// Bundles the API and the runner. npm dependencies stay external.
import { build } from "esbuild";

await build({
  entryPoints: { api: "apps/api/src/main.ts", runner: "apps/runner/src/main.ts" },
  outdir: "dist",
  bundle: true,
  packages: "external",
  platform: "node",
  format: "esm",
  target: "node22",
});
