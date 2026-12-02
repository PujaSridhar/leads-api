import postgres from "postgres";
import { databaseUrl } from "./db-url";
import { ApiError } from "./errors";

type Sql = ReturnType<typeof postgres>;

// One small connection pool per server instance. On Vercel each function instance is
// short-lived, so we keep the pool tiny and connect through Supabase's transaction
// pooler (port 6543), which is why prepared statements are turned off.
const globalForDb = globalThis as unknown as { __leadsSql?: Sql };

export function db(): Sql {
  if (globalForDb.__leadsSql) return globalForDb.__leadsSql;

  const url = databaseUrl();
  if (!url) throw new ApiError(503, "not_configured", "The API is not configured yet.");

  globalForDb.__leadsSql = postgres(url, {
    prepare: false,
    max: 3,
    idle_timeout: 20,
    connect_timeout: 10,
    onnotice: () => {},
  });
  return globalForDb.__leadsSql;
}

/** For tests: close the pool so the process can exit. */
export async function closeDb(): Promise<void> {
  if (globalForDb.__leadsSql) {
    await globalForDb.__leadsSql.end({ timeout: 5 });
    globalForDb.__leadsSql = undefined;
  }
}
