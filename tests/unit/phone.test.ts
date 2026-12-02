import { describe, expect, it } from "vitest";
import { normalizePhone } from "@/lib/phone";

describe("normalizePhone", () => {
  it.each([
    "(416) 555-0199",
    "416-555-0199",
    "416.555.0199",
    "4165550199",
    "+1 416 555 0199",
    "1-416-555-0199",
    "+14165550199",
    "  416 555 0199  ",
    "416-555-0199 ext. 22",
    "416 555 0199 x22",
  ])("normalises %j to +14165550199", (input) => {
    expect(normalizePhone(input)).toEqual({ ok: true, e164: "+14165550199" });
  });

  it("accepts a number sent as a JSON number", () => {
    expect(normalizePhone(9055550123)).toEqual({ ok: true, e164: "+19055550123" });
  });

  it.each([
    [undefined, "required"],
    ["", "required"],
    ["555-0199", "10 digits"],
    ["416 555 01999 9", "10 digits"],
    ["+44 20 7946 0958", "Canadian"],
    ["116 555 0199", "area code"],
    ["911 555 0199", "area code"],
    ["416 155 0199", "not a valid"],
    ["1-800-FLOWERS", "digits"],
    [{ number: "4165550199" }, "required"],
  ])("rejects %j", (input, message) => {
    const result = normalizePhone(input);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain(message);
  });
});
