import type postgres from "postgres";
import { db } from "./db";
import { ApiError, notFound } from "./errors";
import { canTransition, TRANSITIONS, type Status } from "./status";
import type { LeadUpdate, ListQuery, NewLead } from "./validation";

type LeadRow = {
  id: string;
  name: string;
  phone: string;
  phone_raw: string;
  email: string | null;
  source: string;
  budget: string | null;
  looking_for: string | null;
  status: Status;
  created_at: Date;
  updated_at: Date;
};

type NoteRow = { id: string; body: string; author: string | null; kind: string; created_at: Date };

export type Note = { id: number; body: string; author: string | null; kind: string; created_at: string };

export type Lead = {
  id: number;
  name: string;
  phone: string;
  phone_raw: string;
  email: string | null;
  source: string;
  budget: number | null;
  looking_for: string | null;
  status: Status;
  created_at: string;
  updated_at: string;
  notes?: Note[];
};

// Postgres returns bigint and numeric as strings (to avoid precision loss);
// both fit comfortably in a JS number here, so convert at the edge.
function toLead(row: LeadRow, notes?: NoteRow[]): Lead {
  const lead: Lead = {
    id: Number(row.id),
    name: row.name,
    phone: row.phone,
    phone_raw: row.phone_raw,
    email: row.email,
    source: row.source,
    budget: row.budget === null ? null : Number(row.budget),
    looking_for: row.looking_for,
    status: row.status,
    created_at: row.created_at.toISOString(),
    updated_at: row.updated_at.toISOString(),
  };
  if (notes) {
    lead.notes = notes.map((n) => ({
      id: Number(n.id),
      body: n.body,
      author: n.author,
      kind: n.kind,
      created_at: n.created_at.toISOString(),
    }));
  }
  return lead;
}

async function notesFor(sql: postgres.Sql | postgres.TransactionSql, leadId: string | number): Promise<NoteRow[]> {
  return sql<NoteRow[]>`
    select id, body, author, kind, created_at from lead_notes where lead_id = ${leadId} order by id`;
}

/** Describes what a repeat submission said that differs from what we already have. */
function resubmissionNote(existing: LeadRow, input: NewLead): string {
  const parts = [`Submitted again via ${input.source}.`];
  if (input.name.toLowerCase() !== existing.name.toLowerCase()) parts.push(`Name given: ${input.name}.`);
  if (input.email && existing.email && input.email !== existing.email) parts.push(`Email given: ${input.email}.`);
  if (input.budget !== null && existing.budget !== null && input.budget !== Number(existing.budget)) {
    parts.push(`Budget given: ${input.budget}.`);
  }
  if (input.looking_for && existing.looking_for && input.looking_for !== existing.looking_for) {
    parts.push(`Looking for: ${input.looking_for}.`);
  }
  return parts.join(" ");
}

/**
 * Creates a lead, or, if a lead with the same phone number already exists, merges into it.
 * The unique index on phone makes this safe even if two submissions race each other:
 * exactly one insert wins and the other becomes a merge.
 */
export async function createOrMergeLead(input: NewLead): Promise<{ lead: Lead; created: boolean }> {
  return db().begin(async (sql) => {
    const [inserted] = await sql<LeadRow[]>`
      insert into leads (name, phone, phone_raw, email, source, budget, looking_for)
      values (${input.name}, ${input.phone}, ${input.phone_raw}, ${input.email},
              ${input.source}, ${input.budget}, ${input.looking_for})
      on conflict (phone) do nothing
      returning *`;

    if (inserted) {
      if (input.note) {
        await sql`insert into lead_notes (lead_id, body, kind) values (${inserted.id}, ${input.note}, 'agent')`;
      }
      return { lead: toLead(inserted, await notesFor(sql, inserted.id)), created: true };
    }

    // Same person again. Keep the original record and its status; only fill in
    // details we didn't have, and leave a note so the agent sees the new touchpoint.
    const [existing] = await sql<LeadRow[]>`select * from leads where phone = ${input.phone} for update`;
    const [merged] = await sql<LeadRow[]>`
      update leads set
        email       = coalesce(email, ${input.email}),
        budget      = coalesce(budget, ${input.budget}),
        looking_for = coalesce(looking_for, ${input.looking_for})
      where id = ${existing.id}
      returning *`;
    await sql`
      insert into lead_notes (lead_id, body, kind)
      values (${existing.id}, ${resubmissionNote(existing, input)}, 'system')`;
    if (input.note) {
      await sql`insert into lead_notes (lead_id, body, kind) values (${existing.id}, ${input.note}, 'agent')`;
    }
    return { lead: toLead(merged, await notesFor(sql, existing.id)), created: false };
  });
}

export async function getLead(id: number): Promise<Lead> {
  const sql = db();
  const [row] = await sql<LeadRow[]>`select * from leads where id = ${id}`;
  if (!row) throw notFound();
  return toLead(row, await notesFor(sql, id));
}

/**
 * Newest first, using keyset pagination on id: "give me the next N leads older than
 * the last one I saw". Unlike OFFSET, this stays fast at any depth and doesn't skip or
 * repeat rows when new leads arrive while someone is paging.
 */
export async function listLeads(q: ListQuery): Promise<{ leads: Lead[]; hasMore: boolean }> {
  const sql = db();
  const rows = await sql<LeadRow[]>`
    select * from leads
    where true
      ${q.status ? sql`and status = ${q.status}` : sql``}
      ${q.source ? sql`and source = ${q.source}` : sql``}
      ${q.afterId ? sql`and id < ${q.afterId}` : sql``}
    order by id desc
    limit ${q.limit + 1}`;
  const hasMore = rows.length > q.limit;
  return { leads: rows.slice(0, q.limit).map((r) => toLead(r)), hasMore };
}

export async function updateLead(id: number, update: LeadUpdate): Promise<Lead> {
  return db().begin(async (sql) => {
    // Lock the row so two agents changing the same lead at once can't both
    // pass the transition check against a status that's already stale.
    const [lead] = await sql<LeadRow[]>`select * from leads where id = ${id} for update`;
    if (!lead) throw notFound();

    let current = lead;
    if (update.status && update.status !== lead.status) {
      if (!canTransition(lead.status, update.status)) {
        const allowed = TRANSITIONS[lead.status];
        throw new ApiError(
          409,
          "invalid_status_transition",
          allowed.length
            ? `A ${lead.status} lead can't move to ${update.status}. Allowed next: ${allowed.join(", ")}.`
            : `A ${lead.status} lead is final and can't change status.`,
          { from: lead.status, to: update.status, allowed },
        );
      }
      [current] = await sql<LeadRow[]>`update leads set status = ${update.status} where id = ${id} returning *`;
      await sql`
        insert into lead_notes (lead_id, body, author, kind)
        values (${id}, ${`Status changed from ${lead.status} to ${update.status}.`}, ${update.author}, 'system')`;
    }

    if (update.note) {
      await sql`insert into lead_notes (lead_id, body, author, kind) values (${id}, ${update.note}, ${update.author}, 'agent')`;
      if (current === lead) {
        // A new note is activity on the lead, so bump updated_at.
        [current] = await sql<LeadRow[]>`update leads set updated_at = now() where id = ${id} returning *`;
      }
    }

    return toLead(current, await notesFor(sql, id));
  });
}
