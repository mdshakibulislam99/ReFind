create function public.require_verified_claim_resolution()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'resolved'
     and old.status is distinct from 'resolved'
     and (old.status is distinct from 'approved'
          or not old.verified_by_claimant
          or nullif(old.handover_code, '') is null) then
    raise exception 'Approve a verified ownership claim before completing the handover.';
  end if;
  return new;
end;
$$;

create trigger require_verified_claim_resolution
before update of status on public.report_claims
for each row execute function public.require_verified_claim_resolution();

create function public.require_verified_found_report_resolution()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.report_payload ->> 'status' is distinct from 'reunited' then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    -- Existing resolved reports remain editable.
    if old.report_payload ->> 'status' = 'reunited' then
      return new;
    end if;
    if old.report_payload ->> 'type' is distinct from 'found'
       and new.report_payload ->> 'type' is distinct from 'found' then
      return new;
    end if;
  elsif new.report_payload ->> 'type' is distinct from 'found' then
    return new;
  end if;

  if not exists (
    select 1
    from public.report_claims claim
    where claim.report_owner_id = new.owner_id
      and claim.report_id = new.report_id
      and claim.status = 'resolved'
      and claim.verified_by_claimant
      and nullif(claim.handover_code, '') is not null
  ) then
    raise exception 'Complete an approved handover to resolve a found report.';
  end if;

  return new;
end;
$$;

create trigger require_verified_found_report_resolution
after insert or update of report_payload on public.user_reports
for each row execute function public.require_verified_found_report_resolution();
