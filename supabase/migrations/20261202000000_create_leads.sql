-- Leads API schema.
-- Run once in the Supabase SQL editor (or `npm run db:migrate`).

create table if not exists public.leads (
  id           bigint generated always as identity primary key,
  name         text        not null check (char_length(name) between 1 and 200),
  -- Normalised to E.164 (+1XXXXXXXXXX) by the API; this is what duplicates are matched on.
  phone        text        not null check (phone ~ '^\+1[2-9][0-9]{2}[2-9][0-9]{6}$'),
  -- Exactly what the caller sent, kept so an agent can see extensions or typos.
  phone_raw    text        not null check (char_length(phone_raw) <= 100),
  email        text        check (email is null or (char_length(email) <= 254 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  source       text        not null check (source in ('website', 'instagram', 'facebook', 'phone', 'referral')),
  budget       numeric(14, 2) check (budget is null or budget >= 0),
  looking_for  text        check (looking_for is null or char_length(looking_for) <= 2000),
  status       text        not null default 'new'
                           check (status in ('new', 'contacted', 'qualified', 'closed_won', 'closed_lost')),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- One lead per phone number. The API relies on this to merge repeat submissions safely,
-- even when two submissions for the same person arrive at the same moment.
create unique index if not exists leads_phone_key on public.leads (phone);

-- List endpoint: filter by status and/or source, newest first, keyset pagination on id.
create index if not exists leads_status_id_idx on public.leads (status, id desc);
create index if not exists leads_source_id_idx on public.leads (source, id desc);
create index if not exists leads_source_status_id_idx on public.leads (source, status, id desc);

create table if not exists public.lead_notes (
  id          bigint generated always as identity primary key,
  lead_id     bigint      not null references public.leads (id) on delete cascade,
  body        text        not null check (char_length(body) between 1 and 5000),
  author      text        check (author is null or char_length(author) <= 100),
  -- 'agent' = written by a person, 'system' = written by the API (status changes, repeat submissions).
  kind        text        not null default 'agent' check (kind in ('agent', 'system')),
  created_at  timestamptz not null default now()
);

create index if not exists lead_notes_lead_id_idx on public.lead_notes (lead_id, id);

-- Keep updated_at honest no matter who writes to the table.
create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists leads_set_updated_at on public.leads;
create trigger leads_set_updated_at
  before update on public.leads
  for each row execute function public.set_updated_at();

-- Safety net: the API checks status changes first and returns a clear error,
-- but the database refuses an invalid change even if someone edits rows directly.
create or replace function public.check_lead_status_transition() returns trigger
language plpgsql as $$
begin
  if new.status is distinct from old.status and not (
       (old.status = 'new'         and new.status in ('contacted', 'closed_lost'))
    or (old.status = 'contacted'   and new.status in ('qualified', 'closed_lost'))
    or (old.status = 'qualified'   and new.status in ('closed_won', 'closed_lost'))
    or (old.status = 'closed_lost' and new.status = 'contacted')
  ) then
    raise exception 'invalid status transition from % to %', old.status, new.status
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists leads_check_status_transition on public.leads;
create trigger leads_check_status_transition
  before update of status on public.leads
  for each row execute function public.check_lead_status_transition();

-- The API talks to Postgres directly from the server with its own credentials.
-- Turn on row level security with no policies, so Supabase's public REST API
-- (the anon and authenticated roles) can't read or write leads at all.
alter table public.leads enable row level security;
alter table public.lead_notes enable row level security;
-- Supabase has these roles; plain Postgres (local tests) does not, so only revoke where they exist.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on public.leads, public.lead_notes from anon, authenticated;
  end if;
end;
$$;
