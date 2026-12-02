# Leads API

A small REST API that collects real estate leads from every channel (website forms, Instagram, Facebook ads, phone calls, referrals) into one place, so agents can see their leads and move them through the pipeline without losing anyone or calling them twice.

**Live:** https://leads-api-navy.vercel.app (try `GET /api/health` with no key) · **Stack:** Next.js 16 route handlers, TypeScript, Postgres on Supabase, Vitest

## Run it locally

```bash
npm install
cp .env.example .env.local        # fill in DATABASE_URL and API_KEYS
npm run db:migrate                # applies supabase/migrations/*.sql
npm run dev                       # http://localhost:3000
```

**Tests:** `npm test`. Unit tests always run. Integration tests call every route handler against a real Postgres, using the same migration as Supabase; point them at a throwaway database with `TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/leads_test npm test`. CI (GitHub Actions) runs all of them, plus a type-check and production build, on every push.

**Deploy:** create a Supabase project, run the migration in its SQL editor, import this repo on Vercel, and set `API_KEYS`. For the database, either connect the project with Supabase's Vercel integration (it sets `POSTGRES_URL`, which the app picks up) or set `DATABASE_URL` yourself to Supabase's transaction pooler string (port 6543).

## Endpoints

Every `/api/leads` request needs `x-api-key: <key>`. Bodies can be JSON or a plain HTML form post.

```http
POST /api/leads
{ "name": "Priya Sharma", "phone": "(905) 555-0142", "source": "Instagram",
  "budget": "$850,000", "looking_for": "3-bed detached in Brampton", "note": "Prefers evenings" }

201 Created   Location: /api/leads/1
{ "data": { "id": 1, "name": "Priya Sharma", "phone": "+19055550142", "phone_raw": "(905) 555-0142",
            "email": null, "source": "instagram", "budget": 850000, "looking_for": "3-bed detached in Brampton",
            "status": "new", "created_at": "...", "updated_at": "...",
            "notes": [{ "id": 1, "body": "Prefers evenings", "author": null, "kind": "agent", "created_at": "..." }] },
  "duplicate": false }
```

```http
GET /api/leads?status=new&source=instagram&limit=20&cursor=<next_cursor>

200 OK
{ "data": [ { "id": 3, ... }, { "id": 1, ... } ],
  "page": { "limit": 20, "has_more": true, "next_cursor": "aWQ6MQ" } }
```

```http
GET /api/leads/1          → 200 { "data": { ...lead, "notes": [...] } }

PATCH /api/leads/1
{ "status": "contacted", "note": "Left a voicemail", "author": "Sam" }
→ 200 { "data": { ...lead, "status": "contacted", "notes": [..., "Status changed from new to contacted.", "Left a voicemail"] } }
```

Errors always look like `{ "error": { "code", "message", "details?" } }`:

| Status | code | When |
|---|---|---|
| 400 | `validation_error`, `invalid_json` | Bad or missing fields (every bad field is listed in `details`), unreadable body |
| 401 | `unauthorized` | Missing or wrong API key (same answer for both, checked before anything else) |
| 404 | `not_found` | No such lead, or an id that can't be one (`abc`, `0`) |
| 409 | `invalid_status_transition` | Status change not allowed; `details` lists the allowed next statuses |
| 413 / 415 | `payload_too_large` / `unsupported_media_type` | Body over 64 KB, or not JSON or a form |
| 500 | `internal_error` | Anything unexpected. Logged server-side; no SQL or stack traces reach the caller |

`GET /api/health` needs no key. It returns `{"status":"ok","database":"up"}` when the API can reach its database, and a 503 otherwise, so you can tell "up" from "misconfigured" without a key.

## Decisions

**Duplicates.** A person is identified by their phone number, normalised to E.164 (`416-555-0199`, `(416) 555 0199` and `+1 416 555 0199` are all `+14165550199`), with a unique index in Postgres. Submitting the same number again returns **200 with the existing lead and `"duplicate": true`** rather than creating a second record. The original details and status are kept, blanks (email, budget, looking for) are filled in, and a system note records the new touchpoint ("Submitted again via facebook. Looking for: Townhouse in Mississauga."), so the agent sees the renewed interest instead of calling twice. Because the unique index does the deciding, two identical submissions that arrive at the same instant still produce one lead (there's a test for this). I chose phone over email because phone is required and people share family emails more often than phones.

**Status changes.** `new → contacted → qualified → closed_won`, and any open stage can go to `closed_lost`. Skipping stages isn't allowed, so pipeline reports stay meaningful. `closed_won` is final. `closed_lost → contacted` is allowed, because lost leads often come back months later and the agent should pick up the same record with its history. Setting the current status again is a no-op (safe for retries). Each change is recorded as a note. The row is locked while it's checked, so two agents closing the same lead at once can't both win, and a Postgres trigger enforces the same rules even for direct database edits.

**Pagination.** Newest first, with keyset (cursor) pagination on `id`: `limit` defaults to 20, max 100, and `next_cursor` fetches the next page. Unlike `OFFSET`, this stays fast with hundreds of thousands of rows and doesn't skip or repeat leads when new ones arrive while an agent is paging. Indexes cover the status and source filters. The list leaves out notes to keep pages small; fetch one lead for its notes.

**Messy input.** Source is case-insensitive (`Instagram` works). Budget accepts `750000`, `"$750,000"`, `"750k"` or `"1.2M"`, but not ranges or words, which get a clear 400 instead of a guess. Blank form fields count as "not provided". Unknown fields on create (UTM tags from ad tools) are ignored, but on PATCH they're rejected, so a caller who sends `budget` learns it wasn't changed.

**Security.** Keys live in the `API_KEYS` environment variable (comma-separated, so each caller can have its own key and be revoked alone) and are compared in constant time. With no keys configured the API refuses everything rather than running open. The server talks to Postgres directly; row level security is on with no policies, so Supabase's public REST API can't read leads even with the anon key. No secrets are in the repo or its history.

## Assumptions

- "Canadian phone number" means any valid North American (+1) number. I don't check a list of Canadian area codes, since new ones get added and a stale list would silently reject real leads.
- `notes` is a history of separate entries (who wrote what, when), not one text field that gets overwritten.
- One shared lead pool for the team. "Agents see their leads" would need an `assigned_agent` field, which the brief didn't ask for.

## What I'd do next

- Per-key permissions: a website form key that can only create leads, so a leaked form key can't read the whole list.
- Rate limiting per key, and a `GET /api/leads?q=` search by name or phone.
- An `assigned_agent` field and filter, and a "possible duplicate" flag when a new phone comes in with an email we already have.
- Status history as its own table if the team wants funnel reports by time.

## How I used AI

I built this with Claude (Claude Code): it wrote most of the code, tests and this README. Things it got wrong that had to be fixed:

- **A concurrency test that tested nothing.** The first version raced `new → contacted` against `new → closed_lost` and expected one to fail, but both orders are valid (`contacted → closed_lost` and `closed_lost → contacted` are both allowed), so both succeeded. It was rewritten to race `closed_won` against `closed_lost` from `qualified`, where the second one really must be refused.
- **Dependencies.** It first picked Next.js 15, which `npm audit` flagged for a vulnerable PostCSS version, and Vitest 4, which crashed `npm install`. Both were moved to current versions with zero audit findings.
