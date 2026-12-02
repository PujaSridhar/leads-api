import { afterEach, describe, expect, it } from "vitest";
import { requireApiKey } from "@/lib/auth";

const req = (key?: string) => new Request("http://x/api/leads", { headers: key ? { "x-api-key": key } : {} });

describe("requireApiKey", () => {
  const original = process.env.API_KEYS;
  afterEach(() => {
    process.env.API_KEYS = original;
  });

  it("accepts any configured key", () => {
    process.env.API_KEYS = "website-key, reviewer-key";
    expect(() => requireApiKey(req("website-key"))).not.toThrow();
    expect(() => requireApiKey(req("reviewer-key"))).not.toThrow();
  });

  it("rejects a missing or wrong key with 401", () => {
    process.env.API_KEYS = "website-key";
    for (const key of [undefined, "wrong", "website-key-extra", "WEBSITE-KEY"]) {
      expect(() => requireApiKey(req(key))).toThrowError(expect.objectContaining({ status: 401 }));
    }
  });

  it("fails closed when no keys are configured", () => {
    process.env.API_KEYS = "";
    expect(() => requireApiKey(req("anything"))).toThrowError(expect.objectContaining({ status: 503 }));
  });
});
