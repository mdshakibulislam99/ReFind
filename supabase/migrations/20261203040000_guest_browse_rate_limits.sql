create table if not exists public.guest_browse_rate_limits (
  ip_hash text primary key check (ip_hash ~ '^[0-9a-f]{64}$'),
  window_started_at timestamptz not null default now(),
  request_count integer not null default 1 check (request_count > 0)
);

create index if not exists guest_browse_rate_limits_window_idx
  on public.guest_browse_rate_limits (window_started_at);

alter table public.guest_browse_rate_limits enable row level security;
alter table public.guest_browse_rate_limits force row level security;
revoke all on public.guest_browse_rate_limits from public, anon, authenticated;

create or replace function public.consume_guest_browse_rate_limit(
  p_ip_hash text
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_count integer;
begin
  if p_ip_hash is null or p_ip_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'A valid guest rate-limit key is required.';
  end if;

  delete from public.guest_browse_rate_limits
  where window_started_at <= now() - interval '24 hours';

  insert into public.guest_browse_rate_limits as current_limit (
    ip_hash,
    window_started_at,
    request_count
  )
  values (p_ip_hash, now(), 1)
  on conflict (ip_hash) do update
  set window_started_at = case
        when current_limit.window_started_at <= now() - interval '1 hour'
        then now()
        else current_limit.window_started_at
      end,
      request_count = case
        when current_limit.window_started_at <= now() - interval '1 hour'
        then 1
        else current_limit.request_count + 1
      end
  returning request_count into v_count;

  return v_count <= 60;
end;
$$;

revoke all on function public.consume_guest_browse_rate_limit(text)
  from public, anon, authenticated;
grant execute on function public.consume_guest_browse_rate_limit(text)
  to service_role;
