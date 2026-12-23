// Bundles the tools that run inside the sandbox. They must be self-contained: node_modules is not mounted there.
import { build } from "esbuild";

await build({
  entryPoints: ["apps/runner/tools/extract.ts"],
  outdir: "dist/tools",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  outExtension: { ".js": ".mjs" },
});
