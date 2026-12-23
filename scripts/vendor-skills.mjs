// Copies the built-in skills from their source repositories, at pinned commits, into skills/.
// Usage: node scripts/vendor-skills.mjs   (needs git and network access to GitHub)
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const packs = JSON.parse(readFileSync("skills/packs.json", "utf8"));
const TEXT = /\.(md|txt|json|csv|py|sh|js|mjs|cjs|ts|ya?ml)$/i;
const MD = /\.(md|txt)$/i;
const MAX_FILE = 600_000;

/** For each pack: the folders that hold one skill each, and which file types to keep. */
const SOURCES = {
  humanizer: { dirs: ["skills/*"], keep: MD },
  "rust-anything": { dirs: ["skills/*"], keep: MD },
  superpowers: { dirs: ["skills/*"], keep: TEXT },
  "understand-anything": { dirs: ["understand-anything-plugin/skills/*"], keep: MD },
  "cybersecurity": { dirs: ["skills/*"], keep: MD },
  "karpathy": { dirs: ["skills/*"], keep: MD },
  ecc: { dirs: ["skills/*"], keep: MD },
  "ui-ux-pro-max": { dirs: [".claude/skills/*"], keep: TEXT },
  stitch: { dirs: ["plugins/*/skills/*"], keep: TEXT },
};

function expand(root, pattern) {
  return pattern.split("/").reduce((found, part) => found.flatMap((dir) => part === "*"
    ? readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(dir, e.name))
    : [path.join(dir, part)].filter(existsSync)), [root]);
}

const work = mkdtempSync(path.join(tmpdir(), "asx-skills-"));
for (const pack of packs) {
  const source = SOURCES[pack.id];
  if (!source) continue; // written for this project (codegraph)
  const repo = path.join(work, pack.id);
  const git = (...args) => execFileSync("git", ["-C", repo, ...args], { stdio: "pipe" });
  mkdirSync(repo);
  git("init", "-q");
  git("fetch", "-q", "--depth", "1", pack.repo, pack.commit);
  git("checkout", "-q", "FETCH_HEAD");
  const target = path.join("skills", pack.id);
  rmSync(target, { recursive: true, force: true });
  let count = 0;
  for (const dir of source.dirs.flatMap((d) => expand(repo, d))) {
    if (!existsSync(path.join(dir, "SKILL.md"))) continue;
    const out = path.join(target, path.basename(dir));
    cpSync(dir, out, {
      recursive: true,
      filter: (file) => {
        const info = statSync(file, { throwIfNoEntry: false });
        if (!info) return false; // dangling link
        if (info.isDirectory()) return !/^(node_modules|tests?|__tests__|__pycache__)$/.test(path.basename(file));
        return source.keep.test(file) && info.size <= MAX_FILE;
      },
      dereference: true,
    });
    count++;
  }
  const license = ["LICENSE", "LICENSE.md", "LICENSE-MIT"].map((f) => path.join(repo, f)).find(existsSync);
  writeFileSync(path.join(target, "LICENSE"), license ? readFileSync(license) : `MIT (declared in the README of ${pack.repo})\n`);
  console.log(pack.id, count, "skills");
}
rmSync(work, { recursive: true, force: true });
