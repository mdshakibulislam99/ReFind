create table if not exists public.edge_api_rate_limits (
  user_id uuid not null references auth.users(id) on delete cascade,
  action text not null check (
    action in ('index-report', 'search-photo', 'verify-photo', 'browse-reports')
  ),
  window_started_at timestamptz not null default now(),
  request_count integer not null default 1 check (request_count > 0),
  primary key (user_id, action)
);

alter table public.edge_api_rate_limits enable row level security;
alter table public.edge_api_rate_limits force row level security;
revoke all on public.edge_api_rate_limits from public, anon, authenticated;

create or replace function public.consume_edge_api_rate_limit(
  p_user_id uuid,
  p_action text
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_limit integer;
  v_count integer;
begin
  if p_user_id is null then
    raise exception 'An authenticated user is required.';
  end if;

  v_limit := case p_action
    when 'index-report' then 80
    when 'search-photo' then 30
    when 'verify-photo' then 250
    when 'browse-reports' then 120
    else null
  end;
  if v_limit is null then
    raise exception 'Unknown Edge Function rate-limit action.';
  end if;

  insert into public.edge_api_rate_limits as current_limit (
    user_id,
    action,
    window_started_at,
    request_count
  )
  values (p_user_id, p_action, now(), 1)
  on conflict (user_id, action) do update
  set window_started_at = case
        when current_limit.window_started_at
          <= now() - interval '1 hour'
        then now()
        else current_limit.window_started_at
      end,
      request_count = case
        when current_limit.window_started_at
          <= now() - interval '1 hour'
        then 1
        else current_limit.request_count + 1
      end
  returning request_count into v_count;

  return v_count <= v_limit;
end;
$$;

revoke all on function public.consume_edge_api_rate_limit(uuid, text)
  from public, anon, authenticated;
grant execute on function public.consume_edge_api_rate_limit(uuid, text)
  to service_role;
