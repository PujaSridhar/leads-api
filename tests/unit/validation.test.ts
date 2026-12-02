import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/errors";
import { encodeCursor } from "@/lib/cursor";
import { parseLeadId, parseListQuery, validateLeadUpdate, validateNewLead } from "@/lib/validation";

function fieldErrors(fn: () => unknown): string[] {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(ApiError);
    return ((err as ApiError).details as { field: string }[]).map((d) => d.field);
  }
  throw new Error("expected a validation error");
}

describe("validateNewLead", () => {
  it("cleans up a messy but valid submission", () => {
    const lead = validateNewLead({
      name: "  Priya   Sharma ",
      phone: "(905) 555-0142",
      email: " Priya.Sharma@Example.COM ",
      source: "Instagram",
      budget: "$850,000",
      looking_for: " 3-bed detached in Brampton ",
      note: "Prefers evenings",
      utm_campaign: "fall-ads", // unknown fields from ad tools are ignored, not rejected
    });
    expect(lead).toEqual({
      name: "Priya Sharma",
      phone: "+19055550142",
      phone_raw: "(905) 555-0142",
      email: "priya.sharma@example.com",
      source: "instagram",
      budget: 850000,
      looking_for: "3-bed detached in Brampton",
      note: "Prefers evenings",
    });
  });

  it("treats blank optional fields from a web form as not provided", () => {
    const lead = validateNewLead({ name: "A B", phone: "4165550100", source: "website", email: "", budget: "", looking_for: "" });
    expect(lead.email).toBeNull();
    expect(lead.budget).toBeNull();
    expect(lead.looking_for).toBeNull();
  });

  it("reports every problem at once, not just the first", () => {
    expect(fieldErrors(() => validateNewLead({ email: "not-an-email", source: "tiktok", budget: "lots" }))).toEqual([
      "name",
      "phone",
      "email",
      "source",
      "budget",
    ]);
  });

  it("does not let the caller set status", () => {
    const lead = validateNewLead({ name: "A B", phone: "4165550100", source: "phone", status: "closed_won" });
    expect(lead).not.toHaveProperty("status");
  });
});

describe("validateLeadUpdate", () => {
  it("accepts a status, a note, or both", () => {
    expect(validateLeadUpdate({ status: "contacted" })).toEqual({ status: "contacted", note: null, author: null });
    expect(validateLeadUpdate({ note: "Left voicemail", author: "Sam" })).toEqual({
      status: null,
      note: "Left voicemail",
      author: "Sam",
    });
  });

  it("rejects an empty update", () => {
    expect(fieldErrors(() => validateLeadUpdate({}))).toEqual(["body"]);
    expect(fieldErrors(() => validateLeadUpdate({ note: "   " }))).toEqual(["body"]);
  });

  it("rejects fields it can't change instead of silently ignoring them", () => {
    expect(fieldErrors(() => validateLeadUpdate({ status: "contacted", budget: 1 }))).toEqual(["budget"]);
  });

  it("rejects an unknown status", () => {
    expect(fieldErrors(() => validateLeadUpdate({ status: "hot" }))).toEqual(["status"]);
  });
});

describe("parseListQuery", () => {
  it("uses sensible defaults", () => {
    expect(parseListQuery(new URLSearchParams())).toEqual({ status: null, source: null, limit: 20, afterId: null });
  });

  it("reads filters and a cursor", () => {
    const q = parseListQuery(new URLSearchParams({ status: "new", source: "facebook", limit: "50", cursor: encodeCursor(42) }));
    expect(q).toEqual({ status: "new", source: "facebook", limit: 50, afterId: 42 });
  });

  it.each([
    [{ limit: "0" }, "limit"],
    [{ limit: "101" }, "limit"],
    [{ limit: "ten" }, "limit"],
    [{ status: "hot" }, "status"],
    [{ source: "tiktok" }, "source"],
    [{ cursor: "garbage" }, "cursor"],
  ])("rejects %j", (params, field) => {
    expect(fieldErrors(() => parseListQuery(new URLSearchParams(params)))).toEqual([field]);
  });
});

describe("parseLeadId", () => {
  it("accepts positive integers and 404s anything else", () => {
    expect(parseLeadId("12")).toBe(12);
    for (const bad of ["0", "-1", "abc", "1.5", "01", ""]) {
      expect(() => parseLeadId(bad)).toThrowError(/not found/i);
    }
  });
});
