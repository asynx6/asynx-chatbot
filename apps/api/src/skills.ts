import { createHash } from "node:crypto";
import type { Skill, SkillManifest } from "../../../packages/shared/src/index.js";
import type { Context } from "./context.js";
import { writeWorkspaceFile } from "./workspace.js";

interface SkillRow { id: string; manifest: SkillManifest; enabled: boolean; checksum: string; updatedAt: string }
const COLUMNS = `id, manifest, enabled, checksum, updated_at AS "updatedAt"`;
const toSkill = ({ manifest, ...row }: SkillRow): Skill => ({ ...manifest, ...row });

export async function listSkills(ctx: Context, userId: string): Promise<Skill[]> {
  const rows = await ctx.db.query<SkillRow>(`SELECT ${COLUMNS} FROM skills WHERE user_id = $1 ORDER BY name`, [userId]);
  return rows.map(toSkill);
}

export const checksum = (manifest: SkillManifest) =>
  createHash("sha256").update(JSON.stringify({ ...manifest, files: Object.entries(manifest.files).sort() })).digest("hex");

export async function installFiles(root: string, prefix: string, files: Record<string, string>): Promise<void> {
  for (const [name, content] of Object.entries(files)) {
    await writeWorkspaceFile(root, `${prefix}${name}`, Buffer.from(content));
  }
}

/** The interpreter is chosen from the extension; anything else cannot be run. */
export function scriptCommand(file: string): string | null {
  const interpreter = /\.py$/.test(file) ? "python3" : /\.sh$/.test(file) ? "sh" : /\.(js|mjs)$/.test(file) ? "node" : null;
  return interpreter && `${interpreter} '${file}'`; // file names are restricted to [\w.-/] by the manifest schema
}
