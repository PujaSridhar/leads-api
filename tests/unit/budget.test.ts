import { describe, expect, it } from "vitest";
import { parseBudget } from "@/lib/budget";

describe("parseBudget", () => {
  it.each([
    [750000, 750000],
    ["750000", 750000],
    ["$750,000", 750000],
    ["CAD 900,000", 900000],
    ["900000 CAD", 900000],
    ["750k", 750000],
    ["1.2M", 1200000],
    ["  $1,250,000.50 ", 1250000.5],
    [0, 0],
  ])("reads %j as %d", (input, expected) => {
    expect(parseBudget(input)).toEqual({ ok: true, value: expected });
  });

  it.each([undefined, null, "", "   "])("treats %j as no budget", (input) => {
    expect(parseBudget(input)).toEqual({ ok: true, value: null });
  });

  it.each(["700k-800k", "flexible", "-5000", true, [1], Number.NaN, Number.POSITIVE_INFINITY, 1e15])(
    "rejects %j",
    (input) => {
      expect(parseBudget(input).ok).toBe(false);
    },
  );
});
