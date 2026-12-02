import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { canTransition, STATUSES, TRANSITIONS } from "@/lib/status";

describe("status transitions", () => {
  it("allows the normal pipeline, one step at a time", () => {
    expect(canTransition("new", "contacted")).toBe(true);
    expect(canTransition("contacted", "qualified")).toBe(true);
    expect(canTransition("qualified", "closed_won")).toBe(true);
  });

  it("allows marking a lead lost from any open stage", () => {
    for (const from of ["new", "contacted", "qualified"] as const) {
      expect(canTransition(from, "closed_lost")).toBe(true);
    }
  });

  it("lets a lost lead be picked back up", () => {
    expect(canTransition("closed_lost", "contacted")).toBe(true);
  });

  it("never reopens a won deal", () => {
    for (const to of STATUSES) expect(canTransition("closed_won", to)).toBe(false);
  });

  it("does not allow skipping stages or going backwards", () => {
    expect(canTransition("new", "qualified")).toBe(false);
    expect(canTransition("new", "closed_won")).toBe(false);
    expect(canTransition("qualified", "contacted")).toBe(false);
    expect(canTransition("contacted", "new")).toBe(false);
  });

  it("matches the transition rules enforced by the database trigger", () => {
    // The SQL trigger is a safety net; if someone edits one list and not the other, fail loudly.
    const migration = readFileSync(
      path.join(__dirname, "../../supabase/migrations/20261202000000_create_leads.sql"),
      "utf8",
    );
    for (const [from, tos] of Object.entries(TRANSITIONS)) {
      if (tos.length === 0) continue;
      const list = tos.map((t) => `'${t}'`).join(", ");
      const expected = tos.length === 1 ? `new.status = ${list}` : `new.status in (${list})`;
      expect(migration).toContain(`(old.status = '${from}'`);
      expect(migration.replace(/\s+/g, " ")).toContain(`'${from}' and ${expected}`.replace(/\s+/g, " "));
    }
  });
});
