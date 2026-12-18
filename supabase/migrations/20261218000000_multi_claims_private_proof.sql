-- Support multiple simultaneous pending claims per found item
-- and private ownership proof photos visible ONLY to the claimant and finder.

drop index if exists public.report_claims_one_active_per_report_idx;

create unique index if not exists report_claims_one_approved_per_report_idx
  on public.report_claims (report_owner_id, report_id)
  where status = 'approved';

alter table public.report_claims
  add column if not exists claimant_name text,
  add column if not exists proof_photo_path text,
  add column if not exists handover_photo_path text,
  add column if not exists handover_note text;

alter table public.report_claim_messages
  add column if not exists proof_photo_path text;

-- Allow only the uploader OR the claim's (report_owner_id / claimant_id) to read/sign
-- private claim proof photos and private handover security photos from 'report-photos'.
drop policy if exists "Claim participants read claim proof photos"
  on storage.objects;
create policy "Claim participants read claim proof photos"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'report-photos'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or exists (
        select 1
        from public.report_claims claim
        where (
          claim.proof_photo_path = name
          or claim.handover_photo_path = name
          or exists (
            select 1
            from public.report_claim_messages msg
            where msg.claim_id = claim.id
              and msg.proof_photo_path = name
          )
        )
        and (
          claim.report_owner_id = (select auth.uid())
          or claim.claimant_id = (select auth.uid())
        )
      )
    )
  );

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
  v_claimant_name text;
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

  v_claimant_name := coalesce(
    nullif(trim(auth.jwt() -> 'user_metadata' ->> 'full_name'), ''),
    nullif(split_part(coalesce(auth.jwt() ->> 'email', ''), '@', 1), ''),
    'ReFind Member'
  );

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
          claimant_name = v_claimant_name,
          verified_by_claimant = false,
          handover_code = null,
          updated_at = now()
      where id = v_claim_id;
    elsif coalesce(nullif(trim(claimant_name), ''), '') = '' then
      update public.report_claims
      set claimant_name = v_claimant_name
      where id = v_claim_id;
    end if;
    return v_claim_id;
  end if;

  insert into public.report_claims (
    report_owner_id,
    report_id,
    claimant_id,
    claimant_name
  )
  values (v_owner_id, v_report_id, v_user_id, v_claimant_name)
  returning id into v_claim_id;

  return v_claim_id;
end;
$$;

revoke all on function public.create_report_claim(text) from public, anon;
grant execute on function public.create_report_claim(text) to authenticated;

drop function if exists public.post_report_claim_message(uuid, text, text, boolean, text);

create or replace function public.post_report_claim_message(
  p_claim_id uuid,
  p_message_id text,
  p_body text,
  p_is_verification_answer boolean default false,
  p_suggested_meetup text default null,
  p_proof_photo_path text default null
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
  v_clean_photo_path text;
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

  v_clean_photo_path := nullif(trim(coalesce(p_proof_photo_path, '')), '');
  if v_clean_photo_path is not null then
    if position('..' in v_clean_photo_path) > 0
       or not (v_clean_photo_path like v_user_id::text || '/claims/%') then
      raise exception 'Invalid proof photo path.';
    end if;
  end if;

  v_sender_name := coalesce(
    nullif(trim(auth.jwt() -> 'user_metadata' ->> 'full_name'), ''),
    nullif(split_part(coalesce(auth.jwt() ->> 'email', ''), '@', 1), ''),
    'ReFind Member'
  );

  insert into public.report_claim_messages (
    id,
    claim_id,
    sender_id,
    sender_name,
    body,
    is_verification_answer,
    suggested_meetup,
    proof_photo_path
  )
  values (
    p_message_id,
    p_claim_id,
    v_user_id,
    v_sender_name,
    trim(p_body),
    p_is_verification_answer,
    nullif(trim(p_suggested_meetup), ''),
    v_clean_photo_path
  )
  on conflict (claim_id, id) do nothing;

  update public.report_claims
  set verified_by_claimant = verified_by_claimant or p_is_verification_answer,
      claimant_name = case
        when v_claim.claimant_id = v_user_id then coalesce(nullif(trim(claimant_name), ''), v_sender_name)
        else claimant_name
      end,
      proof_photo_path = case
        when v_clean_photo_path is not null and v_claim.claimant_id = v_user_id
          then coalesce(proof_photo_path, v_clean_photo_path)
        else proof_photo_path
      end,
      updated_at = now()
  where id = p_claim_id;
end;
$$;

revoke all on function public.post_report_claim_message(
  uuid, text, text, boolean, text, text
) from public, anon;
grant execute on function public.post_report_claim_message(
  uuid, text, text, boolean, text, text
) to authenticated;

drop function if exists public.set_report_claim_status(uuid, text);

create or replace function public.set_report_claim_status(
  p_claim_id uuid,
  p_status text,
  p_handover_photo_path text default null,
  p_handover_note text default null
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
  v_clean_handover_path text;
  v_clean_note text;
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

  if p_status = 'approved' and exists (
    select 1
    from public.report_claims other
    where other.report_owner_id = v_claim.report_owner_id
      and other.report_id = v_claim.report_id
      and other.id <> v_claim.id
      and other.status = 'approved'
  ) then
    raise exception 'Another claim is already approved for this item. Reject or resolve it first.';
  end if;

  v_clean_handover_path := nullif(trim(coalesce(p_handover_photo_path, '')), '');
  if v_clean_handover_path is not null then
    if position('..' in v_clean_handover_path) > 0
       or not (v_clean_handover_path like v_user_id::text || '/claims/%') then
      raise exception 'Invalid handover security photo path.';
    end if;
  end if;

  v_clean_note := nullif(trim(coalesce(p_handover_note, '')), '');
  if v_clean_note is not null and length(v_clean_note) > 500 then
    v_clean_note := left(v_clean_note, 500);
  end if;

  v_code := case
    when p_status = 'approved' then coalesce(
      v_claim.handover_code,
      'HND-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))
    )
    when p_status = 'resolved' then v_claim.handover_code
    else null
  end;

  update public.report_claims
  set status = p_status,
      handover_code = v_code,
      handover_photo_path = case
        when p_status = 'resolved' and v_clean_handover_path is not null
          then v_clean_handover_path
        else handover_photo_path
      end,
      handover_note = case
        when p_status = 'resolved' and v_clean_note is not null
          then v_clean_note
        else handover_note
      end,
      updated_at = now()
  where id = p_claim_id;

  return coalesce(v_code, '');
end;
$$;

revoke all on function public.set_report_claim_status(
  uuid, text, text, text
) from public, anon;
grant execute on function public.set_report_claim_status(
  uuid, text, text, text
) to authenticated;

-- Allow an authenticated claimant with an approved/resolved claim to still load
-- a safe redacted summary of their reunited item after public_report_listings closes.
create or replace function public.get_claimed_report_summaries()
returns table (
  public_id text,
  report_id text,
  report_owner_id uuid,
  case_code text,
  title text,
  category text,
  color_name text,
  brand text,
  description text,
  status text,
  occurred_at timestamptz,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = public, auth
as $$
  select
    'cloud-' || claim.report_owner_id::text || '-' || claim.report_id as public_id,
    claim.report_id,
    claim.report_owner_id,
    coalesce(rep.report_payload ->> 'caseCode', 'RF-0000') as case_code,
    coalesce(rep.report_payload ->> 'title', 'Claimed item') as title,
    coalesce(rep.report_payload ->> 'category', 'accessories') as category,
    coalesce(rep.report_payload ->> 'colorName', 'Black') as color_name,
    coalesce(rep.report_payload ->> 'brand', '') as brand,
    coalesce(rep.report_payload ->> 'description', '') as description,
    coalesce(rep.report_payload ->> 'status', 'reunited') as status,
    coalesce((rep.report_payload ->> 'occurredAt')::timestamptz, rep.created_at) as occurred_at,
    rep.created_at
  from public.report_claims claim
  join public.user_reports rep
    on rep.owner_id = claim.report_owner_id
   and rep.report_id = claim.report_id
  where claim.claimant_id = auth.uid()
    and coalesce(auth.jwt() ->> 'is_anonymous', 'false') = 'false'
    and claim.status in ('approved', 'resolved');
$$;

revoke all on function public.get_claimed_report_summaries() from public, anon;
grant execute on function public.get_claimed_report_summaries() to authenticated;
