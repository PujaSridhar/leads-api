import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { db } from "@/lib/db";

/**
 * Integration tests run against a real Postgres (never your Supabase production DB).
 * Set TEST_DATABASE_URL, e.g. postgres://postgres:postgres@localhost:5432/leads_test
 * The same migration file you run on Supabase is applied here, so tests exercise the
 * real constraints, unique index and triggers.
 */
export const TEST_DB = process.env.TEST_DATABASE_URL;
export const API_KEY = "test-key-123";

export async function prepareDatabase(): Promise<void> {
  process.env.DATABASE_URL = TEST_DB;
  process.env.API_KEYS = `${API_KEY},second-key`;
  const dir = path.join(__dirname, "../../supabase/migrations");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    await db().unsafe(readFileSync(path.join(dir, file), "utf8"));
  }
}

export async function resetData(): Promise<void> {
  await db()`truncate lead_notes, leads restart identity cascade`;
}

type Options = { method?: string; body?: unknown; key?: string | null; headers?: Record<string, string> };

/** Builds a Request like the one Next.js would hand the route handler. */
export function request(url: string, { method = "GET", body, key = API_KEY, headers = {} }: Options = {}): Request {
  const h: Record<string, string> = { ...headers };
  if (key) h["x-api-key"] = key;
  let payload: string | undefined;
  if (body !== undefined) {
    payload = typeof body === "string" ? body : JSON.stringify(body);
    h["content-type"] ??= "application/json";
  }
  return new Request(`http://localhost${url}`, { method, headers: h, body: payload });
}

export const ctx = (id: string | number) => ({ params: Promise.resolve({ id: String(id) }) });
