// Applies every SQL file in supabase/migrations, in name order, to DATABASE_URL.
// Each migration is written to be safe to run more than once.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set");
  process.exit(1);
}

const dir = path.join(process.cwd(), "supabase", "migrations");
const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
const sql = postgres(url, { prepare: false, max: 1, onnotice: () => {} });

try {
  for (const file of files) {
    await sql.unsafe(await readFile(path.join(dir, file), "utf8"));
    console.log(`applied ${file}`);
  }
} finally {
  await sql.end();
}
