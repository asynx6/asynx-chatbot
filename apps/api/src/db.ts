import { mkdir, readdir, readFile } from "node:fs/promises";
import path from "node:path";

export interface Db {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}

/**
 * PostgreSQL when DATABASE_URL is set; otherwise embedded PostgreSQL (PGlite)
 * for local development and tests. Both run the same SQL and migrations.
 */
export async function openDb(databaseUrl: string | undefined, dataDir: string | undefined): Promise<Db> {
  if (databaseUrl) {
    const { default: pg } = await import("pg");
    const pool = new pg.Pool({ connectionString: databaseUrl, max: 10 });
    pool.on("error", (error) => console.error("database pool error", error.message));
    return {
      query: async <T>(text: string, params: unknown[] = []) => (await pool.query(text, params)).rows as T[],
      exec: async (sql) => void (await pool.query(sql)),
      close: () => pool.end(),
    };
  }
  const { PGlite } = await import("@electric-sql/pglite");
  if (dataDir) await mkdir(dataDir, { recursive: true });
  const lite = new PGlite(dataDir);
  return {
    query: async <T>(text: string, params: unknown[] = []) => (await lite.query(text, params)).rows as T[],
    exec: async (sql) => void (await lite.exec(sql)),
    close: () => lite.close(),
  };
}

export async function migrate(db: Db, dir = path.resolve("apps/api/migrations")): Promise<void> {
  await db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY)");
  const applied = new Set((await db.query<{ name: string }>("SELECT name FROM schema_migrations")).map((r) => r.name));
  for (const name of (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort()) {
    if (applied.has(name)) continue;
    const sql = await readFile(path.join(dir, name), "utf8");
    // A single multi-statement exec is atomic, so a failed migration leaves no partial schema.
    await db.exec(`BEGIN; ${sql}; INSERT INTO schema_migrations VALUES ('${name.replaceAll("'", "''")}'); COMMIT;`);
  }
}
