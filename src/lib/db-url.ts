/**
 * The Postgres connection string, server-side only.
 * DATABASE_URL wins if set; otherwise POSTGRES_URL, which Supabase's Vercel integration
 * fills in automatically (it points at the transaction pooler on port 6543).
 * That string carries extra query parameters for other clients (e.g. `supa=base-pooler.x`).
 * postgres.js would forward unknown ones to the server as session settings, which the pooler
 * rejects, so only the parameters we understand are kept.
 */
const KEEP = new Set(["sslmode"]);

export function databaseUrl(env: Record<string, string | undefined> = process.env): string | undefined {
  const raw = env.DATABASE_URL || env.POSTGRES_URL;
  if (!raw) return undefined;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return raw; // let the driver report a malformed string
  }
  for (const key of [...url.searchParams.keys()]) {
    if (!KEEP.has(key)) url.searchParams.delete(key);
  }
  return url.toString();
}
