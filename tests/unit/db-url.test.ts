import { describe, expect, it } from "vitest";
import { databaseUrl } from "@/lib/db-url";

describe("databaseUrl", () => {
  it("prefers DATABASE_URL", () => {
    expect(databaseUrl({ DATABASE_URL: "postgres://a@h:5432/db", POSTGRES_URL: "postgres://b@h:6543/db" })).toBe(
      "postgres://a@h:5432/db",
    );
  });

  it("falls back to the POSTGRES_URL that Supabase's Vercel integration sets, dropping extra parameters", () => {
    expect(
      databaseUrl({ POSTGRES_URL: "postgres://postgres.ref:pw@aws-0-us-east-1.pooler.supabase.com:6543/postgres?sslmode=require&supa=base-pooler.x" }),
    ).toBe("postgres://postgres.ref:pw@aws-0-us-east-1.pooler.supabase.com:6543/postgres?sslmode=require");
  });

  it("is undefined when nothing is configured", () => {
    expect(databaseUrl({})).toBeUndefined();
    expect(databaseUrl({ DATABASE_URL: "" })).toBeUndefined();
  });
});
