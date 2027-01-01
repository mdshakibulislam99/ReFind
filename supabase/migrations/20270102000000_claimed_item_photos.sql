drop function if exists public.get_claimed_report_summaries();

create function public.get_claimed_report_summaries()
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
  photos jsonb,
  occurred_at timestamptz,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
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
    coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'label', coalesce(nullif(photo.value ->> 'label', ''), 'Item photo'),
            'storagePath', photo.value ->> 'storagePath'
          )
          order by photo.ordinality
        )
        from jsonb_array_elements(
          case
            when jsonb_typeof(rep.report_payload -> 'photos') = 'array'
              then rep.report_payload -> 'photos'
            else '[]'::jsonb
          end
        ) with ordinality as photo(value, ordinality)
        where nullif(photo.value ->> 'storagePath', '') is not null
          and left(
            photo.value ->> 'storagePath',
            length(claim.report_owner_id::text || '/' || claim.report_id || '/')
          ) = claim.report_owner_id::text || '/' || claim.report_id || '/'
      ),
      '[]'::jsonb
    ) as photos,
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

drop policy if exists "Claim participants read claimed item photos"
  on storage.objects;
create policy "Claim participants read claimed item photos"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'report-photos'
    and exists (
      select 1
      from public.report_claims claim
      where claim.report_owner_id::text = (storage.foldername(name))[1]
        and claim.report_id = (storage.foldername(name))[2]
        and claim.status in ('approved', 'resolved')
        and (
          claim.report_owner_id = (select auth.uid())
          or claim.claimant_id = (select auth.uid())
        )
    )
  );

notify pgrst, 'reload schema';
