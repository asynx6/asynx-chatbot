import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { en } from "../apps/web/src/i18n/en.js";
import { id } from "../apps/web/src/i18n/id.js";

const keys = (value: object, prefix = ""): string[] =>
  Object.entries(value).flatMap(([k, v]) => (typeof v === "object" ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`]));

describe("translations", () => {
  it("has the same non-empty keys in English and Indonesian", () => {
    expect(keys(id)).toEqual(keys(en));
    expect(JSON.stringify(id)).not.toContain('""');
  });

  it("translates every error code the server can return", async () => {
    const dirs = ["apps/api/src", "apps/api/src/routes", "apps/runner/src"];
    let source = "";
    for (const dir of dirs) {
      for (const file of await readdir(dir)) if (file.endsWith(".ts")) source += await readFile(path.join(dir, file), "utf8");
    }
    const codes = [...source.matchAll(/(?:AppError\(\d+, |code: |finish\()"([a-z_]+)"/g)].map((m) => m[1]!);
    codes.push(...[...source.matchAll(/"(sandbox_[a-z]+)"/g)].map((m) => m[1]!));
    const known = new Set([...Object.keys(en.errors), "invalid_tool_input"]); // tool errors go to the model, not the UI
    expect(codes.filter((code) => !known.has(code))).toEqual([]);
    expect(codes.length).toBeGreaterThan(15);
  });
});
