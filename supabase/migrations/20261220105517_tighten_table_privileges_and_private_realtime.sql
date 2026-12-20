begin;

-- Preserve required CRUD while removing table-level capabilities the browser
-- client never needs. Existing RLS policies remain unchanged.
revoke truncate, references, trigger, maintain
  on table public.knowledge_documents, public.knowledge_folders
  from authenticated;

revoke truncate, references, trigger, maintain
  on table public.profiles
  from authenticated;

-- Keep notification plumbing outside exposed schemas. The trigger is the only
-- entry point; API roles must not be able to invoke the function directly.
create schema if not exists app_private;
revoke all on schema app_private from public, anon, authenticated, service_role;

create or replace function app_private.broadcast_user_owned_changes()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, realtime
as $function$
declare
  v_row jsonb;
  v_user_id uuid;
begin
  if tg_op = 'DELETE' then
    v_row := pg_catalog.to_jsonb(old);
  else
    v_row := pg_catalog.to_jsonb(new);
  end if;

  v_user_id := nullif(v_row ->> 'user_id', '')::uuid;
  if v_user_id is null then
    raise exception 'Cannot broadcast a user-owned row without user_id';
  end if;

  -- Send metadata only. Content, titles, and other user data never enter the
  -- Realtime message payload. The private topic is authorized by auth.uid().
  perform realtime.send(
    pg_catalog.jsonb_build_object(
      'table', tg_table_name,
      'operation', tg_op,
      'id', v_row ->> 'id',
      'version', v_row ->> 'version',
      'record_date', v_row ->> 'record_date'
    ),
    'table_change',
    'user:' || v_user_id::text,
    true
  );

  return null;
end;
$function$;

revoke all on function app_private.broadcast_user_owned_changes()
  from public, anon, authenticated, service_role;

drop policy if exists zhi_xing_users_receive_own_table_changes
  on realtime.messages;

create policy zhi_xing_users_receive_own_table_changes
  on realtime.messages
  for select
  to authenticated
  using (
    extension = 'broadcast'
    and topic = 'user:' || (select auth.uid())::text
  );

drop trigger if exists zhi_xing_broadcast_changes on public.knowledge_documents;
create trigger zhi_xing_broadcast_changes
  after insert or update or delete on public.knowledge_documents
  for each row execute function app_private.broadcast_user_owned_changes();

drop trigger if exists zhi_xing_broadcast_changes on public.knowledge_folders;
create trigger zhi_xing_broadcast_changes
  after insert or update or delete on public.knowledge_folders
  for each row execute function app_private.broadcast_user_owned_changes();

drop trigger if exists zhi_xing_broadcast_changes on public.daily_records;
create trigger zhi_xing_broadcast_changes
  after insert or update or delete on public.daily_records
  for each row execute function app_private.broadcast_user_owned_changes();

commit;
