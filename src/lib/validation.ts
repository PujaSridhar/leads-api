import { parseBudget } from "./budget";
import { badRequest, notFound, type FieldError } from "./errors";
import { normalizePhone } from "./phone";
import { isSource, SOURCES, type Source } from "./sources";
import { isStatus, STATUSES, type Status } from "./status";
import { decodeCursor } from "./cursor";

export type NewLead = {
  name: string;
  phone: string;
  phone_raw: string;
  email: string | null;
  source: Source;
  budget: number | null;
  looking_for: string | null;
  note: string | null;
};

export type LeadUpdate = { status: Status | null; note: string | null; author: string | null };

export type ListQuery = { status: Status | null; source: Source | null; limit: number; afterId: number | null };

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;

/** Trims text and treats "" as "not provided", which is what most web forms send for blank fields. */
function optionalText(value: unknown, field: string, max: number, errors: FieldError[]): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") {
    errors.push({ field, message: `${field} must be text` });
    return null;
  }
  const trimmed = value.trim();
  if (trimmed === "") return null;
  if (trimmed.length > max) {
    errors.push({ field, message: `${field} must be at most ${max} characters` });
    return null;
  }
  return trimmed;
}

export function validateNewLead(body: Record<string, unknown>): NewLead {
  const errors: FieldError[] = [];

  // name
  let name = "";
  if (typeof body.name !== "string" || body.name.trim() === "") {
    errors.push({ field: "name", message: "name is required" });
  } else {
    name = body.name.trim().replace(/\s+/g, " ");
    if (name.length > 200) errors.push({ field: "name", message: "name must be at most 200 characters" });
  }

  // phone
  const phone = normalizePhone(body.phone);
  if (!phone.ok) errors.push({ field: "phone", message: phone.message });
  const phone_raw = String(body.phone ?? "").trim().slice(0, 100);

  // email (optional, but must be valid if given)
  let email = optionalText(body.email, "email", 254, errors);
  if (email !== null) {
    email = email.toLowerCase();
    if (!EMAIL.test(email)) {
      errors.push({ field: "email", message: "email must be a valid email address" });
      email = null;
    }
  }

  // source (case-insensitive, so "Instagram" from an ad tool still works)
  const rawSource = typeof body.source === "string" ? body.source.trim().toLowerCase() : body.source;
  if (rawSource === undefined || rawSource === null || rawSource === "") {
    errors.push({ field: "source", message: `source is required, one of: ${SOURCES.join(", ")}` });
  } else if (!isSource(rawSource)) {
    errors.push({ field: "source", message: `source must be one of: ${SOURCES.join(", ")}` });
  }

  // budget
  const budget = parseBudget(body.budget);
  if (!budget.ok) errors.push({ field: "budget", message: budget.message });

  const looking_for = optionalText(body.looking_for, "looking_for", 2000, errors);
  // Accept either "note" or "notes" for a first note, since both are natural for a form to send.
  const note = optionalText(body.note ?? body.notes, body.note !== undefined ? "note" : "notes", 5000, errors);

  if (errors.length > 0) throw badRequest("Some fields are missing or invalid.", errors);

  return {
    name,
    phone: (phone as { e164: string }).e164,
    phone_raw,
    email,
    source: rawSource as Source,
    budget: (budget as { value: number | null }).value,
    looking_for,
    note,
  };
}

const UPDATABLE = ["status", "note", "author"];

export function validateLeadUpdate(body: Record<string, unknown>): LeadUpdate {
  const errors: FieldError[] = [];

  // Reject fields we don't update, instead of silently ignoring them: a caller who
  // sends {"budget": 900000} should learn it didn't change rather than assume it did.
  for (const key of Object.keys(body)) {
    if (!UPDATABLE.includes(key)) {
      errors.push({ field: key, message: `${key} can't be changed here; only status and note can be updated` });
    }
  }

  let status: Status | null = null;
  if (body.status !== undefined && body.status !== null) {
    const value = typeof body.status === "string" ? body.status.trim().toLowerCase() : body.status;
    if (!isStatus(value)) {
      errors.push({ field: "status", message: `status must be one of: ${STATUSES.join(", ")}` });
    } else {
      status = value;
    }
  }

  const note = optionalText(body.note, "note", 5000, errors);
  const author = optionalText(body.author, "author", 100, errors);

  if (errors.length === 0 && status === null && note === null) {
    errors.push({ field: "body", message: "send a status, a note, or both" });
  }
  if (errors.length > 0) throw badRequest("Some fields are missing or invalid.", errors);

  return { status, note, author };
}

export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 100;

export function parseListQuery(params: URLSearchParams): ListQuery {
  const errors: FieldError[] = [];

  const statusParam = params.get("status");
  let status: Status | null = null;
  if (statusParam !== null && statusParam !== "") {
    if (isStatus(statusParam)) status = statusParam;
    else errors.push({ field: "status", message: `status must be one of: ${STATUSES.join(", ")}` });
  }

  const sourceParam = params.get("source");
  let source: Source | null = null;
  if (sourceParam !== null && sourceParam !== "") {
    if (isSource(sourceParam)) source = sourceParam;
    else errors.push({ field: "source", message: `source must be one of: ${SOURCES.join(", ")}` });
  }

  let limit = DEFAULT_LIMIT;
  const limitParam = params.get("limit");
  if (limitParam !== null && limitParam !== "") {
    const n = Number(limitParam);
    if (!Number.isInteger(n) || n < 1 || n > MAX_LIMIT) {
      errors.push({ field: "limit", message: `limit must be a whole number from 1 to ${MAX_LIMIT}` });
    } else {
      limit = n;
    }
  }

  let afterId: number | null = null;
  const cursorParam = params.get("cursor");
  if (cursorParam !== null && cursorParam !== "") {
    afterId = decodeCursor(cursorParam);
    if (afterId === null) errors.push({ field: "cursor", message: "cursor is not valid; use next_cursor from a previous page" });
  }

  if (errors.length > 0) throw badRequest("Some query parameters are invalid.", errors);
  return { status, source, limit, afterId };
}

/** Lead ids are positive integers. Anything else can't be a lead, so it's a plain 404. */
export function parseLeadId(raw: string): number {
  if (!/^[1-9]\d{0,15}$/.test(raw)) throw notFound();
  return Number(raw);
}
