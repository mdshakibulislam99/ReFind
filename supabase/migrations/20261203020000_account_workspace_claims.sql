create table if not exists public.user_account_state (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  state jsonb not null default '{}'::jsonb
    check (jsonb_typeof(state) = 'object'),
  updated_at timestamptz not null default now()
);

alter table public.user_account_state enable row level security;
alter table public.user_account_state force row level security;

drop policy if exists "Users manage their account state"
  on public.user_account_state;
create policy "Users manage their account state"
  on public.user_account_state
  for all
  to authenticated
  using (
    owner_id = (select auth.uid())
    and coalesce((select (auth.jwt() ->> 'is_anonymous')::boolean), false) = false
  )
  with check (
    owner_id = (select auth.uid())
    and coalesce((select (auth.jwt() ->> 'is_anonymous')::boolean), false) = false
  );

revoke all on public.user_account_state from anon;
grant select, insert, update, delete on public.user_account_state to authenticated;

create table if not exists public.public_report_listings (
  owner_id uuid not null references auth.users(id) on delete cascade,
  report_id text not null,
  public_id text not null unique,
  report_type text not null check (report_type in ('lost', 'found')),
  report_status text not null check (report_status in ('open', 'reunited')),
  flagged boolean not null default false,
  report_payload jsonb not null check (jsonb_typeof(report_payload) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (owner_id, report_id)
);

alter table public.public_report_listings enable row level security;
alter table public.public_report_listings force row level security;
revoke all on public.public_report_listings from anon, authenticated;

create table if not exists public.report_claims (
  id uuid primary key default gen_random_uuid(),
  report_owner_id uuid not null references auth.users(id) on delete cascade,
  report_id text not null,
  claimant_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'resolved')),
  verified_by_claimant boolean not null default false,
  handover_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (report_owner_id, report_id)
    references public.user_reports(owner_id, report_id) on delete cascade,
  unique (report_owner_id, report_id, claimant_id),
  check (report_owner_id <> claimant_id)
);

create unique index if not exists report_claims_one_active_per_report_idx
  on public.report_claims (report_owner_id, report_id)
  where status in ('pending', 'approved');

alter table public.report_claims enable row level security;
alter table public.report_claims force row level security;

drop policy if exists "Claim participants read claims" on public.report_claims;
create policy "Claim participants read claims"
  on public.report_claims
  for select
  to authenticated
  using (
    (
      report_owner_id = (select auth.uid())
      or claimant_id = (select auth.uid())
    )
    and coalesce((select (auth.jwt() ->> 'is_anonymous')::boolean), false) = false
  );

revoke all on public.report_claims from anon, authenticated;
grant select on public.report_claims to authenticated;

create table if not exists public.report_claim_messages (
  id text not null,
  claim_id uuid not null references public.report_claims(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  sender_name text not null,
  body text not null check (length(body) between 1 and 2000),
  is_verification_answer boolean not null default false,
  suggested_meetup text,
  created_at timestamptz not null default now(),
  primary key (claim_id, id)
);

create index if not exists report_claim_messages_timeline_idx
  on public.report_claim_messages (claim_id, created_at);

alter table public.report_claim_messages enable row level security;
alter table public.report_claim_messages force row level security;

drop policy if exists "Claim participants read messages"
  on public.report_claim_messages;
create policy "Claim participants read messages"
  on public.report_claim_messages
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.report_claims claim
      where claim.id = report_claim_messages.claim_id
        and (
          claim.report_owner_id = (select auth.uid())
          or claim.claimant_id = (select auth.uid())
        )
    )
    and coalesce((select (auth.jwt() ->> 'is_anonymous')::boolean), false) = false
  );

revoke all on public.report_claim_messages from anon, authenticated;
grant select on public.report_claim_messages to authenticated;

create or replace function public.create_report_claim(p_public_id text)
returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_user_id uuid := auth.uid();
  v_owner_id uuid;
  v_report_id text;
  v_claim_id uuid;
  v_existing_status text;
begin
  if v_user_id is null or coalesce(auth.jwt() ->> 'is_anonymous', 'false') = 'true' then
    raise exception 'A registered account is required.';
  end if;

  select listing.owner_id, listing.report_id
    into v_owner_id, v_report_id
  from public.public_report_listings listing
  where listing.public_id = p_public_id
    and listing.report_type = 'found'
    and listing.report_status = 'open'
    and listing.flagged = false;

  if v_owner_id is null then
    raise exception 'This report is no longer available for claims.';
  end if;
  if v_owner_id = v_user_id then
    raise exception 'You cannot claim your own report.';
  end if;

  select claim.id, claim.status
    into v_claim_id, v_existing_status
  from public.report_claims claim
  where claim.report_owner_id = v_owner_id
    and claim.report_id = v_report_id
    and claim.claimant_id = v_user_id;

  if v_claim_id is not null then
    if v_existing_status = 'rejected' then
      update public.report_claims
      set status = 'pending',
          verified_by_claimant = false,
          handover_code = null,
          updated_at = now()
      where id = v_claim_id;
    end if;
    return v_claim_id;
  end if;

  insert into public.report_claims (
    report_owner_id,
    report_id,
    claimant_id
  )
  values (v_owner_id, v_report_id, v_user_id)
  returning id into v_claim_id;

  return v_claim_id;
end;
$$;

revoke all on function public.create_report_claim(text) from public, anon;
grant execute on function public.create_report_claim(text) to authenticated;

create or replace function public.post_report_claim_message(
  p_claim_id uuid,
  p_message_id text,
  p_body text,
  p_is_verification_answer boolean default false,
  p_suggested_meetup text default null
)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_user_id uuid := auth.uid();
  v_claim public.report_claims%rowtype;
  v_sender_name text;
begin
  if v_user_id is null or coalesce(auth.jwt() ->> 'is_anonymous', 'false') = 'true' then
    raise exception 'A registered account is required.';
  end if;

  select * into v_claim
  from public.report_claims
  where id = p_claim_id
    and (report_owner_id = v_user_id or claimant_id = v_user_id)
  for update;
  if not found then
    raise exception 'Claim not found.';
  end if;
  if p_is_verification_answer and v_claim.claimant_id <> v_user_id then
    raise exception 'Only the claimant can submit an ownership answer.';
  end if;
  if v_claim.status in ('rejected', 'resolved') then
    raise exception 'This claim is no longer accepting messages.';
  end if;
  if length(trim(p_body)) < 1 or length(p_body) > 2000 then
    raise exception 'Message must contain 1–2000 characters.';
  end if;
  if p_is_verification_answer and length(trim(p_body)) < 6 then
    raise exception 'Ownership answers must contain at least 6 characters.';
  end if;

  v_sender_name := coalesce(
    nullif(auth.jwt() -> 'user_metadata' ->> 'full_name', ''),
    nullif(auth.jwt() ->> 'email', ''),
    'ReFind member'
  );

  insert into public.report_claim_messages (
    id,
    claim_id,
    sender_id,
    sender_name,
    body,
    is_verification_answer,
    suggested_meetup
  )
  values (
    p_message_id,
    p_claim_id,
    v_user_id,
    v_sender_name,
    trim(p_body),
    p_is_verification_answer,
    nullif(trim(p_suggested_meetup), '')
  )
  on conflict (claim_id, id) do nothing;

  update public.report_claims
  set verified_by_claimant = verified_by_claimant or p_is_verification_answer,
      status = case
        when p_is_verification_answer and status = 'pending' then 'pending'
        else status
      end,
      updated_at = now()
  where id = p_claim_id;
end;
$$;

revoke all on function public.post_report_claim_message(
  uuid, text, text, boolean, text
) from public, anon;
grant execute on function public.post_report_claim_message(
  uuid, text, text, boolean, text
) to authenticated;

create or replace function public.set_report_claim_status(
  p_claim_id uuid,
  p_status text
)
returns text
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_user_id uuid := auth.uid();
  v_claim public.report_claims%rowtype;
  v_code text;
begin
  if v_user_id is null or coalesce(auth.jwt() ->> 'is_anonymous', 'false') = 'true' then
    raise exception 'A registered account is required.';
  end if;
  if p_status not in ('approved', 'rejected', 'resolved') then
    raise exception 'Invalid claim status.';
  end if;

  select * into v_claim
  from public.report_claims
  where id = p_claim_id
    and report_owner_id = v_user_id
  for update;
  if not found then
    raise exception 'Only the report owner can update this claim.';
  end if;
  if p_status = 'approved' and not v_claim.verified_by_claimant then
    raise exception 'The claimant must answer the ownership question first.';
  end if;

  v_code := case when p_status = 'approved'
    then coalesce(
      v_claim.handover_code,
      'HND-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))
    )
    else null
  end;

  update public.report_claims
  set status = p_status,
      handover_code = v_code,
      updated_at = now()
  where id = p_claim_id;

  return coalesce(v_code, '');
end;
$$;

revoke all on function public.set_report_claim_status(uuid, text) from public, anon;
grant execute on function public.set_report_claim_status(uuid, text) to authenticated;
