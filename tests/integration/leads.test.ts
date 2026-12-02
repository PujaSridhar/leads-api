import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GET as listLeads, POST as createLead } from "@/app/api/leads/route";
import { GET as getLead, PATCH as patchLead } from "@/app/api/leads/[id]/route";
import { GET as health } from "@/app/api/health/route";
import { closeDb, db } from "@/lib/db";
import { ctx, prepareDatabase, request, resetData, TEST_DB } from "./setup";

const priya = {
  name: "Priya Sharma",
  phone: "(905) 555-0142",
  email: "priya@example.com",
  source: "instagram",
  budget: "$850,000",
  looking_for: "3-bed detached in Brampton",
};

async function create(body: Record<string, unknown> = priya) {
  const res = await createLead(request("/api/leads", { method: "POST", body }));
  return { res, json: await res.json() };
}

describe.skipIf(!TEST_DB)("Leads API (against a real Postgres)", () => {
  beforeAll(prepareDatabase);
  beforeEach(resetData);
  afterAll(closeDb);

  describe("authentication", () => {
    it("rejects requests with no key or a wrong key on every endpoint", async () => {
      for (const key of [null, "wrong-key"]) {
        const responses = [
          await createLead(request("/api/leads", { method: "POST", body: priya, key })),
          await listLeads(request("/api/leads", { key })),
          await getLead(request("/api/leads/1", { key }), ctx(1)),
          await patchLead(request("/api/leads/1", { method: "PATCH", body: { status: "contacted" }, key }), ctx(1)),
        ];
        for (const res of responses) {
          expect(res.status).toBe(401);
          expect((await res.json()).error.code).toBe("unauthorized");
        }
      }
      // ...and nothing was written.
      expect((await db()`select count(*)::int as n from leads`)[0].n).toBe(0);
    });

    it("checks the key before revealing whether a lead exists", async () => {
      const res = await getLead(request("/api/leads/999", { key: null }), ctx(999));
      expect(res.status).toBe(401);
    });
  });

  describe("GET /api/health", () => {
    it("needs no key and reports that the database is reachable", async () => {
      const res = await health();
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ status: "ok", database: "up" });
    });
  });

  describe("POST /api/leads", () => {
    it("creates a lead with normalised fields, status new and timestamps", async () => {
      const { res, json } = await create();
      expect(res.status).toBe(201);
      expect(res.headers.get("location")).toBe(`/api/leads/${json.data.id}`);
      expect(json.duplicate).toBe(false);
      expect(json.data).toMatchObject({
        name: "Priya Sharma",
        phone: "+19055550142",
        phone_raw: "(905) 555-0142",
        email: "priya@example.com",
        source: "instagram",
        budget: 850000,
        status: "new",
        notes: [],
      });
      expect(Date.parse(json.data.created_at)).not.toBeNaN();
    });

    it("accepts a plain HTML form post", async () => {
      const res = await createLead(
        request("/api/leads", {
          method: "POST",
          body: "name=Sam+Lee&phone=416-555-0100&source=website&email=",
          headers: { "content-type": "application/x-www-form-urlencoded" },
        }),
      );
      expect(res.status).toBe(201);
      expect((await res.json()).data).toMatchObject({ name: "Sam Lee", phone: "+14165550100", email: null });
    });

    it("returns 400 with every invalid field listed", async () => {
      const { res, json } = await create({ name: "", phone: "12345", source: "tiktok", email: "nope" });
      expect(res.status).toBe(400);
      expect(json.error.code).toBe("validation_error");
      expect(json.error.details.map((d: { field: string }) => d.field)).toEqual(["name", "phone", "email", "source"]);
    });

    it.each([
      ["not json at all", "application/json", 400, "invalid_json"],
      ["[1,2,3]", "application/json", 400, "invalid_json"],
      ["", "application/json", 400, "invalid_json"],
      ["<lead/>", "application/xml", 415, "unsupported_media_type"],
    ])("rejects a bad body %j", async (body, type, status, code) => {
      const res = await createLead(request("/api/leads", { method: "POST", body, headers: { "content-type": type } }));
      expect(res.status).toBe(status);
      expect((await res.json()).error.code).toBe(code);
    });

    it("ignores an attempt to set status on create", async () => {
      const { json } = await create({ ...priya, status: "closed_won" });
      expect(json.data.status).toBe("new");
    });
  });

  describe("duplicate submissions", () => {
    it("merges the same phone number typed differently into one lead", async () => {
      const first = await create();
      const second = await create({
        name: "Priya S.",
        phone: "+1 905-555-0142",
        source: "facebook",
        looking_for: "Townhouse in Mississauga",
        note: "Saw the Facebook ad",
      });

      expect(second.res.status).toBe(200);
      expect(second.json.duplicate).toBe(true);
      expect(second.json.data.id).toBe(first.json.data.id);
      // The original details are kept...
      expect(second.json.data).toMatchObject({ name: "Priya Sharma", source: "instagram", looking_for: "3-bed detached in Brampton" });
      // ...and the agent can see the second touchpoint.
      const bodies = second.json.data.notes.map((n: { body: string }) => n.body);
      expect(bodies[0]).toContain("Submitted again via facebook.");
      expect(bodies[0]).toContain("Looking for: Townhouse in Mississauga.");
      expect(bodies[1]).toBe("Saw the Facebook ad");
      expect((await db()`select count(*)::int as n from leads`)[0].n).toBe(1);
    });

    it("fills in details the first submission was missing", async () => {
      await create({ name: "Jo Tran", phone: "6475550111", source: "phone" });
      const { json } = await create({ name: "Jo Tran", phone: "647 555 0111", source: "website", email: "jo@example.com", budget: 600000 });
      expect(json.data).toMatchObject({ email: "jo@example.com", budget: 600000 });
    });

    it("keeps the current status when a worked lead submits again", async () => {
      const { json: created } = await create();
      await patchLead(request(`/api/leads/${created.data.id}`, { method: "PATCH", body: { status: "contacted" } }), ctx(created.data.id));
      const { json } = await create();
      expect(json.data.status).toBe("contacted");
    });

    it("handles two identical submissions arriving at the same moment", async () => {
      const results = await Promise.all([create(), create(), create()]);
      expect(results.map((r) => r.res.status).sort()).toEqual([200, 200, 201]);
      expect(new Set(results.map((r) => r.json.data.id)).size).toBe(1);
    });
  });

  describe("GET /api/leads/:id", () => {
    it("returns the lead with its notes", async () => {
      const { json: created } = await create({ ...priya, note: "Call after 6pm" });
      const res = await getLead(request(`/api/leads/${created.data.id}`), ctx(created.data.id));
      expect(res.status).toBe(200);
      const { data } = await res.json();
      expect(data.id).toBe(created.data.id);
      expect(data.notes).toEqual([expect.objectContaining({ body: "Call after 6pm", kind: "agent" })]);
    });

    it.each(["999", "abc", "0", "-3"])("returns 404 for %j", async (id) => {
      const res = await getLead(request(`/api/leads/${id}`), ctx(id));
      expect(res.status).toBe(404);
      expect((await res.json()).error.code).toBe("not_found");
    });
  });

  describe("PATCH /api/leads/:id", () => {
    const patch = (id: number, body: unknown) =>
      patchLead(request(`/api/leads/${id}`, { method: "PATCH", body }), ctx(id));

    it("moves a lead through the pipeline and records each change", async () => {
      const { json: created } = await create();
      const id = created.data.id;
      expect((await patch(id, { status: "contacted", author: "Sam" })).status).toBe(200);
      expect((await patch(id, { status: "qualified" })).status).toBe(200);
      const res = await patch(id, { status: "closed_won", note: "Offer accepted on Maple St" });
      const { data } = await res.json();

      expect(data.status).toBe("closed_won");
      expect(data.notes.map((n: { body: string }) => n.body)).toEqual([
        "Status changed from new to contacted.",
        "Status changed from contacted to qualified.",
        "Status changed from qualified to closed_won.",
        "Offer accepted on Maple St",
      ]);
      expect(data.notes[0].author).toBe("Sam");
      expect(Date.parse(data.updated_at)).toBeGreaterThan(Date.parse(created.data.updated_at));
    });

    it("refuses to skip stages, with the allowed next steps in the error", async () => {
      const { json: created } = await create();
      const res = await patch(created.data.id, { status: "closed_won" });
      expect(res.status).toBe(409);
      const { error } = await res.json();
      expect(error.code).toBe("invalid_status_transition");
      expect(error.details).toEqual({ from: "new", to: "closed_won", allowed: ["contacted", "closed_lost"] });
    });

    it("never reopens a won deal", async () => {
      const { json: created } = await create();
      const id = created.data.id;
      for (const status of ["contacted", "qualified", "closed_won"]) await patch(id, { status });
      const res = await patch(id, { status: "contacted" });
      expect(res.status).toBe(409);
      expect((await res.json()).error.message).toContain("final");
    });

    it("lets a lost lead be picked back up", async () => {
      const { json: created } = await create();
      await patch(created.data.id, { status: "closed_lost" });
      const res = await patch(created.data.id, { status: "contacted", note: "Called back, ready to look again" });
      expect(res.status).toBe(200);
      expect((await res.json()).data.status).toBe("contacted");
    });

    it("treats setting the same status again as a harmless no-op", async () => {
      const { json: created } = await create();
      const res = await patch(created.data.id, { status: "new" });
      expect(res.status).toBe(200);
      expect((await res.json()).data.notes).toEqual([]);
    });

    it("adds a note on its own and bumps updated_at", async () => {
      const { json: created } = await create();
      const res = await patch(created.data.id, { note: "Left a voicemail" });
      const { data } = await res.json();
      expect(data.status).toBe("new");
      expect(data.notes.map((n: { body: string }) => n.body)).toEqual(["Left a voicemail"]);
      expect(Date.parse(data.updated_at)).toBeGreaterThan(Date.parse(created.data.updated_at));
    });

    it("rejects bad updates", async () => {
      const { json: created } = await create();
      expect((await patch(created.data.id, {})).status).toBe(400);
      expect((await patch(created.data.id, { status: "hot" })).status).toBe(400);
      expect((await patch(created.data.id, { budget: 1 })).status).toBe(400);
      expect((await patch(999, { status: "contacted" })).status).toBe(404);
    });

    it("only lets one of two racing status changes win", async () => {
      const { json: created } = await create();
      const id = created.data.id;
      await patch(id, { status: "contacted" });
      await patch(id, { status: "qualified" });
      // Two agents close the same qualified lead at once, one as won and one as lost.
      // Whichever lands second must be checked against the new status, not the stale one.
      const [a, b] = await Promise.all([patch(id, { status: "closed_won" }), patch(id, { status: "closed_lost" })]);
      expect([a.status, b.status].sort()).toEqual([200, 409]);
    });

    it("is backed by the database, which also refuses bad transitions", async () => {
      const { json: created } = await create();
      await expect(db()`update leads set status = 'closed_won' where id = ${created.data.id}`).rejects.toThrow(
        /invalid status transition/,
      );
    });
  });

  describe("GET /api/leads", () => {
    async function seed(n: number) {
      const sources = ["website", "instagram", "facebook", "phone", "referral"];
      for (let i = 0; i < n; i++) {
        await create({ name: `Lead ${i}`, phone: `416555${String(1000 + i).padStart(4, "0")}`, source: sources[i % 5] });
      }
    }
    const list = async (qs = "") => (await listLeads(request(`/api/leads${qs}`))).json();

    it("returns newest first with a page envelope", async () => {
      await seed(3);
      const json = await list();
      expect(json.data.map((l: { name: string }) => l.name)).toEqual(["Lead 2", "Lead 1", "Lead 0"]);
      expect(json.page).toEqual({ limit: 20, has_more: false, next_cursor: null });
      expect(json.data[0]).not.toHaveProperty("notes");
    });

    it("walks every lead exactly once with the cursor, even as new leads arrive", async () => {
      await seed(25);
      const seen: number[] = [];
      let cursor: string | null = null;
      let pages = 0;
      do {
        const json = await list(`?limit=10${cursor ? `&cursor=${cursor}` : ""}`);
        seen.push(...json.data.map((l: { id: number }) => l.id));
        cursor = json.page.next_cursor;
        pages++;
        // A new lead lands mid-way through paging: it must not shift later pages.
        if (pages === 1) await create({ name: "Late arrival", phone: "4165559999", source: "phone" });
      } while (cursor);

      expect(pages).toBe(3);
      expect(seen).toHaveLength(25);
      expect(new Set(seen).size).toBe(25);
    });

    it("filters by status and source together", async () => {
      await seed(10);
      const [first] = (await list("?source=website")).data;
      await patchLead(request(`/api/leads/${first.id}`, { method: "PATCH", body: { status: "contacted" } }), ctx(first.id));

      const websiteNew = await list("?source=website&status=new");
      const websiteContacted = await list("?source=website&status=contacted");
      expect(websiteNew.data.every((l: { source: string; status: string }) => l.source === "website" && l.status === "new")).toBe(true);
      expect(websiteContacted.data.map((l: { id: number }) => l.id)).toEqual([first.id]);
    });

    it("rejects invalid filters and limits with 400", async () => {
      for (const qs of ["?status=hot", "?source=tiktok", "?limit=500", "?cursor=nope"]) {
        const res = await listLeads(request(`/api/leads${qs}`));
        expect(res.status).toBe(400);
      }
    });
  });

  it("returns a clean 500 without leaking internals when the database fails", async () => {
    const { json: created } = await create();
    await db()`alter table lead_notes rename to lead_notes_gone`;
    try {
      const res = await getLead(request(`/api/leads/${created.data.id}`), ctx(created.data.id));
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body.error.code).toBe("internal_error");
      expect(JSON.stringify(body)).not.toMatch(/lead_notes|relation|select/i);
    } finally {
      await db()`alter table lead_notes_gone rename to lead_notes`;
    }
  });
});
