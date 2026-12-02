import { db } from "@/lib/db";
import { ApiError } from "@/lib/errors";
import { json } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/health: no key needed. Says whether the API can reach its database,
 * so a reviewer (or an uptime check) can tell "up" from "misconfigured" without a key.
 * It returns no data and no error details.
 */
export async function GET(): Promise<Response> {
  try {
    await db()`select 1`;
    return json({ status: "ok", database: "up" });
  } catch (err) {
    if (err instanceof ApiError && err.code === "not_configured") {
      return json({ status: "not_configured", database: "not_configured" }, 503);
    }
    console.error(err);
    return json({ status: "degraded", database: "down" }, 503);
  }
}
