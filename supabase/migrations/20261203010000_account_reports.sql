create table if not exists public.user_reports (
  owner_id uuid not null references auth.users(id) on delete cascade,
  report_id text not null,
  report_payload jsonb not null check (jsonb_typeof(report_payload) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (owner_id, report_id)
);

alter table public.user_reports enable row level security;
alter table public.user_reports force row level security;

drop policy if exists "Users read their own reports" on public.user_reports;
create policy "Users read their own reports"
  on public.user_reports
  for select
  to authenticated
  using (owner_id = (select auth.uid()));

drop policy if exists "Users create their own reports" on public.user_reports;
create policy "Users create their own reports"
  on public.user_reports
  for insert
  to authenticated
  with check (owner_id = (select auth.uid()));

drop policy if exists "Users update their own reports" on public.user_reports;
create policy "Users update their own reports"
  on public.user_reports
  for update
  to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

drop policy if exists "Users delete their own reports" on public.user_reports;
create policy "Users delete their own reports"
  on public.user_reports
  for delete
  to authenticated
  using (owner_id = (select auth.uid()));

revoke all on public.user_reports from anon;
grant select, insert, update, delete on public.user_reports to authenticated;
