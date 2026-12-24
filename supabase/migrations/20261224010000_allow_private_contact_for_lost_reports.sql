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
