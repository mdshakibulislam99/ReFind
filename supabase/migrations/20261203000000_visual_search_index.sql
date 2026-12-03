create extension if not exists postgis with schema extensions;
create extension if not exists pg_trgm with schema extensions;

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'report-photos',
  'report-photos',
  false,
  6291456,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy "Users manage their own ReFind photos"
  on storage.objects
  for all
  to authenticated
  using (
    bucket_id = 'report-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'report-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create table if not exists public.report_photo_index (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  report_id text not null,
  photo_key text not null,
  photo_sha256 text not null,
  photo_path text not null,
  report_type text not null check (report_type in ('lost', 'found')),
  report_status text not null check (report_status in ('open', 'reunited')),
  flagged boolean not null default false,
  title text not null,
  category text not null,
  color_name text not null,
  brand text not null default '',
  description text not null default '',
  building_id text not null,
  location extensions.geography(point, 4326) not null,
  occurred_at timestamptz not null,
  report_payload jsonb not null,
  visual_profile jsonb not null,
  search_text text not null default '',
  indexed_at timestamptz not null default now(),
  unique (owner_id, report_id, photo_key)
);

create index if not exists report_photo_index_location_idx
  on public.report_photo_index using gist (location);
create index if not exists report_photo_index_profile_text_idx
  on public.report_photo_index using gin (search_text extensions.gin_trgm_ops);
create index if not exists report_photo_index_search_state_idx
  on public.report_photo_index (report_type, report_status, flagged);

alter table public.report_photo_index enable row level security;
alter table public.report_photo_index force row level security;

create or replace function public.search_report_photo_index(
  p_profile jsonb,
  p_lat double precision,
  p_lng double precision,
  p_area_radius_meters integer,
  p_route_stops jsonb default '[]'::jsonb,
  p_primary_limit integer default 5,
  p_global_limit integer default 5,
  p_report_type text default 'found'
)
returns table (
  result_group text,
  report_id text,
  photo_path text,
  report_payload jsonb,
  visual_profile jsonb,
  retrieval_score double precision,
  distance_meters double precision
)
language sql
stable
security definer
set search_path = public, extensions
as $$
  with query_point as (
    select st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography as point
  ),
  query_terms as (
    select
      lower(concat_ws(
        ' ',
        p_profile ->> 'summary',
        p_profile ->> 'product_type',
        p_profile ->> 'brand',
        p_profile ->> 'model',
        p_profile ->> 'color',
        p_profile ->> 'material',
        p_profile ->> 'shape',
        p_profile ->> 'category'
      )) as search_text,
      lower(coalesce(p_profile ->> 'product_type', '')) as product_type,
      lower(coalesce(p_profile ->> 'category', '')) as category,
      lower(coalesce(p_profile ->> 'color', '')) as color,
      lower(coalesce(p_profile ->> 'brand', '')) as brand,
      coalesce(p_profile -> 'distinctive_marks', '[]'::jsonb) as distinctive_marks,
      coalesce(p_profile -> 'tags', '[]'::jsonb) as tags
  ),
  route_points as (
    select st_setsrid(st_makepoint(stop.lng, stop.lat), 4326)::geography as point
    from jsonb_to_recordset(coalesce(p_route_stops, '[]'::jsonb))
      as stop(lat double precision, lng double precision)
    where stop.lat between -90 and 90 and stop.lng between -180 and 180
  ),
  eligible as (
    select
      indexed.*,
      st_distance(indexed.location, query_point.point) as distance_meters,
      (
        st_dwithin(
          indexed.location,
          query_point.point,
          greatest(100, least(coalesce(p_area_radius_meters, 800), 10000))
        )
        or exists (
          select 1
          from route_points
          where st_dwithin(indexed.location, route_points.point, 450)
        )
      ) as is_primary,
      least(1.0, greatest(0.0,
        case
          when query_terms.search_text = '' then 0
          else extensions.similarity(query_terms.search_text, indexed.search_text)
        end * 0.30
        + case
          when query_terms.product_type <> ''
            and query_terms.product_type = lower(coalesce(indexed.visual_profile ->> 'product_type', ''))
          then 0.22 else 0
        end
        + case
          when query_terms.category <> ''
            and query_terms.category = lower(coalesce(indexed.visual_profile ->> 'category', ''))
          then 0.18 else 0
        end
        + case
          when query_terms.color <> ''
            and query_terms.color = lower(coalesce(indexed.visual_profile ->> 'color', ''))
          then 0.10 else 0
        end
        + case
          when query_terms.brand <> ''
            and query_terms.brand = lower(coalesce(indexed.visual_profile ->> 'brand', ''))
          then 0.10 else 0
        end
        + case
          when exists (
            select 1
            from jsonb_array_elements_text(query_terms.distinctive_marks) q(mark)
            join jsonb_array_elements_text(
              coalesce(indexed.visual_profile -> 'distinctive_marks', '[]'::jsonb)
            ) c(mark) on lower(q.mark) = lower(c.mark)
          ) then 0.10 else 0
        end
        + case
          when exists (
            select 1
            from jsonb_array_elements_text(query_terms.tags) q(tag)
            join jsonb_array_elements_text(
              coalesce(indexed.visual_profile -> 'tags', '[]'::jsonb)
            ) c(tag) on lower(q.tag) = lower(c.tag)
          ) then 0.08 else 0
        end
      )) as retrieval_score
    from public.report_photo_index indexed
    cross join query_point
    cross join query_terms
    where p_report_type in ('lost', 'found', 'all')
      and (p_report_type = 'all' or indexed.report_type = p_report_type)
      and indexed.report_status = 'open'
      and indexed.flagged = false
      and indexed.location is not null
      and (
        indexed.title is not null
        and jsonb_typeof(indexed.visual_profile) = 'object'
      )
      and (
        st_dwithin(
          indexed.location,
          query_point.point,
          greatest(100, least(coalesce(p_area_radius_meters, 800), 10000))
        )
        or exists (
          select 1
          from route_points
          where st_dwithin(indexed.location, route_points.point, 450)
        )
        or indexed.search_text % query_terms.search_text
        or (
          query_terms.category <> ''
          and query_terms.category = lower(coalesce(indexed.visual_profile ->> 'category', ''))
        )
        or (
          query_terms.product_type <> ''
          and query_terms.product_type = lower(coalesce(indexed.visual_profile ->> 'product_type', ''))
        )
        or (
          query_terms.brand <> ''
          and query_terms.brand = lower(coalesce(indexed.visual_profile ->> 'brand', ''))
        )
      )
  ),
  ranked as (
    select
      eligible.*,
      row_number() over (
        partition by eligible.owner_id, eligible.report_id
        order by eligible.retrieval_score desc, eligible.indexed_at desc
      ) as photo_rank
    from eligible
  ),
  primary_results as (
    select
      'nearby'::text as result_group,
      ranked.report_id,
      ranked.photo_path,
      ranked.report_payload,
      ranked.visual_profile,
      ranked.retrieval_score,
      ranked.distance_meters
    from ranked
    where ranked.photo_rank = 1 and ranked.is_primary
    order by ranked.retrieval_score desc, ranked.distance_meters asc
    limit greatest(0, least(coalesce(p_primary_limit, 5), 10))
  ),
  global_results as (
    select
      'outside_area'::text as result_group,
      ranked.report_id,
      ranked.photo_path,
      ranked.report_payload,
      ranked.visual_profile,
      ranked.retrieval_score,
      ranked.distance_meters
    from ranked
    where ranked.photo_rank = 1 and not ranked.is_primary
    order by ranked.retrieval_score desc
    limit greatest(0, least(coalesce(p_global_limit, 5), 10))
  )
  select * from primary_results
  union all
  select * from global_results;
$$;

revoke all on public.report_photo_index from anon, authenticated;
revoke all on function public.search_report_photo_index(
  jsonb, double precision, double precision, integer, jsonb, integer, integer, text
) from public, anon, authenticated;
grant all on public.report_photo_index to service_role;
grant execute on function public.search_report_photo_index(
  jsonb, double precision, double precision, integer, jsonb, integer, integer, text
) to service_role;
