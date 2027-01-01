create table if not exists public.report_chat_participants (
  report_owner_id uuid not null,
  report_id text not null,
  participant_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (report_owner_id, report_id, participant_id),
  foreign key (report_owner_id, report_id)
    references public.user_reports(owner_id, report_id) on delete cascade
);

alter table public.report_chat_participants enable row level security;
alter table public.report_chat_participants force row level security;

drop policy if exists "Report chat participants read their membership"
  on public.report_chat_participants;
create policy "Report chat participants read their membership"
  on public.report_chat_participants
  for select
  to authenticated
  using (
    participant_id = (select auth.uid())
    or report_owner_id = (select auth.uid())
  );

revoke all on public.report_chat_participants from public, anon, authenticated;
grant select on public.report_chat_participants to authenticated;

create table if not exists public.report_chat_messages (
  report_owner_id uuid not null,
  report_id text not null,
  public_id text not null,
  id text not null,
  sender_id uuid not null references auth.users(id) on delete cascade,
  sender_name text not null,
  sender_role text not null check (sender_role in ('owner', 'member')),
  body text not null default '' check (length(body) <= 2000),
  suggested_meetup text,
  attachment_photo_path text,
  created_at timestamptz not null default now(),
  primary key (report_owner_id, report_id, id),
  foreign key (report_owner_id, report_id)
    references public.user_reports(owner_id, report_id) on delete cascade,
  check (body <> '' or attachment_photo_path is not null)
);

create index if not exists report_chat_messages_thread_idx
  on public.report_chat_messages (public_id, created_at);

alter table public.report_chat_messages enable row level security;
alter table public.report_chat_messages force row level security;

drop policy if exists "Report participants read chat messages"
  on public.report_chat_messages;
create policy "Report participants read chat messages"
  on public.report_chat_messages
  for select
  to authenticated
  using (
    report_owner_id = (select auth.uid())
    or exists (
      select 1
      from public.report_chat_participants participant
      where participant.report_owner_id = report_chat_messages.report_owner_id
        and participant.report_id = report_chat_messages.report_id
        and participant.participant_id = (select auth.uid())
    )
  );

revoke all on public.report_chat_messages from public, anon, authenticated;
grant select on public.report_chat_messages to authenticated;

create or replace function public.post_report_chat_message(
  p_public_id text,
  p_message_id text,
  p_body text,
  p_suggested_meetup text default null,
  p_attachment_photo_path text default null
)
returns setof public.report_chat_messages
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_owner_id uuid;
  v_report_id text;
  v_public_id text;
  v_body text := trim(coalesce(p_body, ''));
  v_meetup text := nullif(trim(coalesce(p_suggested_meetup, '')), '');
  v_sender_name text;
  v_photo_path text := nullif(trim(coalesce(p_attachment_photo_path, '')), '');
begin
  if v_user_id is null
    or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'Sign in to send chat messages.';
  end if;
  if p_message_id is null or length(trim(p_message_id)) not between 1 and 80 then
    raise exception 'Invalid chat message id.';
  end if;
  if length(v_body) > 2000 or length(coalesce(v_meetup, '')) > 180 then
    raise exception 'Chat message is too long.';
  end if;
  if v_body = '' and v_photo_path is null then
    raise exception 'Write a message or attach a photo.';
  end if;
  if v_photo_path is not null and v_photo_path not in (
    v_user_id::text || '/chat/' || trim(p_message_id) || '.jpg',
    v_user_id::text || '/chat/' || trim(p_message_id) || '.png',
    v_user_id::text || '/chat/' || trim(p_message_id) || '.webp'
  ) then
    raise exception 'Invalid chat photo path.';
  end if;

  select listing.owner_id, listing.report_id, listing.public_id
    into v_owner_id, v_report_id, v_public_id
  from public.public_report_listings listing
  where listing.public_id = p_public_id
    and listing.report_status = 'open'
    and not listing.flagged;

  if v_owner_id is null then
    raise exception 'This report is not available for chat.';
  end if;

  if v_user_id <> v_owner_id then
    insert into public.report_chat_participants (
      report_owner_id, report_id, participant_id
    )
    values (v_owner_id, v_report_id, v_user_id)
    on conflict do nothing;
  end if;

  v_sender_name := nullif(trim(auth.jwt() -> 'user_metadata' ->> 'full_name'), '');
  if v_sender_name is null then
    v_sender_name := 'Community Member';
  end if;

  insert into public.report_chat_messages (
    report_owner_id,
    report_id,
    public_id,
    id,
    sender_id,
    sender_name,
    sender_role,
    body,
    suggested_meetup,
    attachment_photo_path
  )
  values (
    v_owner_id,
    v_report_id,
    v_public_id,
    trim(p_message_id),
    v_user_id,
    left(v_sender_name, 80),
    case when v_user_id = v_owner_id then 'owner' else 'member' end,
    v_body,
    v_meetup,
    v_photo_path
  )
  on conflict (report_owner_id, report_id, id) do nothing;

  return query
    select message.*
    from public.report_chat_messages message
    where message.report_owner_id = v_owner_id
      and message.report_id = v_report_id
      and message.id = trim(p_message_id);
end;
$$;

revoke all on function public.post_report_chat_message(
  text, text, text, text, text
) from public, anon;
grant execute on function public.post_report_chat_message(
  text, text, text, text, text
) to authenticated;

drop policy if exists "Report chat participants read attached photos"
  on storage.objects;
create policy "Report chat participants read attached photos"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'report-photos'
    and exists (
      select 1
      from public.report_chat_messages message
      where message.attachment_photo_path = storage.objects.name
        and (
          message.report_owner_id = (select auth.uid())
          or exists (
            select 1
            from public.report_chat_participants participant
            where participant.report_owner_id = message.report_owner_id
              and participant.report_id = message.report_id
              and participant.participant_id = (select auth.uid())
          )
        )
    )
  );

do $$
begin
  if exists (
    select 1 from pg_publication where pubname = 'supabase_realtime'
  ) and not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'report_chat_messages'
  ) then
    alter publication supabase_realtime
      add table public.report_chat_messages;
  end if;
end;
$$;

notify pgrst, 'reload schema';
