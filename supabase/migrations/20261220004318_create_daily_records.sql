create table public.daily_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  record_date date not null,
  content text not null default '' check (char_length(content) <= 100000),
  version bigint not null default 1 check (version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint daily_records_user_record_date_key unique (user_id, record_date),
  constraint daily_records_user_id_id_key unique (user_id, id)
);

create index daily_records_user_date_idx
  on public.daily_records (user_id, record_date desc);

create or replace function public.touch_daily_record()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  new.updated_at := now();
  if new.content is distinct from old.content then
    new.version := old.version + 1;
  end if;
  return new;
end;
$$;

create trigger daily_records_touch_updated_at
before update on public.daily_records
for each row execute function public.touch_daily_record();

alter table public.daily_records enable row level security;

create policy "daily_records_select_own" on public.daily_records
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "daily_records_insert_own" on public.daily_records
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "daily_records_update_own" on public.daily_records
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "daily_records_delete_own" on public.daily_records
  for delete to authenticated
  using ((select auth.uid()) = user_id);

revoke all on public.daily_records from public, anon;
grant select, insert, update, delete on public.daily_records to authenticated;
grant usage on schema public to authenticated;

create or replace function public.restore_personal_snapshot(
  p_folders jsonb,
  p_documents jsonb,
  p_daily_records jsonb,
  p_restore_daily_records boolean,
  p_mode text
)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_user_id uuid := auth.uid();
  v_record jsonb;
  v_daily_id uuid;
  v_daily_date date;
  v_content text;
  v_daily_count integer := 0;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  if p_mode is distinct from 'replace' then
    raise exception 'Only replacement restore is supported';
  end if;

  if p_restore_daily_records
     and (p_daily_records is null or jsonb_typeof(p_daily_records) <> 'array') then
    raise exception 'Daily records restore payload must be a JSON array';
  end if;

  if p_restore_daily_records and jsonb_array_length(p_daily_records) > 20000 then
    raise exception 'Daily records restore payload exceeds record limit';
  end if;

  perform public.restore_knowledge_snapshot(p_folders, p_documents, p_mode);

  if p_restore_daily_records then
    delete from public.daily_records where user_id = v_user_id;

    for v_record in
      select value
        from pg_catalog.jsonb_array_elements(p_daily_records) as rows(value)
    loop
      if v_record->>'user_id' is distinct from v_user_id::text then
        raise exception 'Daily record owner does not match the authenticated user';
      end if;

      v_daily_id := coalesce(nullif(v_record->>'id', '')::uuid, gen_random_uuid());
      v_daily_date := (v_record->>'record_date')::date;
      v_content := coalesce(v_record->>'content', '');

      if char_length(v_content) > 100000 then
        raise exception 'Daily record content exceeds the maximum length';
      end if;

      insert into public.daily_records (
        id, user_id, record_date, content, version, created_at, updated_at
      ) values (
        v_daily_id,
        v_user_id,
        v_daily_date,
        v_content,
        greatest(1, coalesce((v_record->>'version')::bigint, 1)),
        coalesce(nullif(v_record->>'created_at', '')::timestamptz, now()),
        coalesce(nullif(v_record->>'updated_at', '')::timestamptz, now())
      );

      v_daily_count := v_daily_count + 1;
    end loop;
  end if;

  return pg_catalog.jsonb_build_object(
    'mode', 'replace',
    'daily_records_restored', v_daily_count,
    'daily_records_replaced', p_restore_daily_records
  );
end;
$$;

revoke all on function public.restore_personal_snapshot(jsonb, jsonb, jsonb, boolean, text)
  from public, anon;
grant execute on function public.restore_personal_snapshot(jsonb, jsonb, jsonb, boolean, text)
  to authenticated;
