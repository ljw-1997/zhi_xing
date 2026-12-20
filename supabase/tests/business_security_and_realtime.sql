-- Run this file against the linked zhi_xing database using the SQL editor
-- or Supabase MCP execute_sql. It performs assertions only and changes no data.
do $test$
declare
  v_table text;
  v_privilege text;
  v_count integer;
  v_is_rls_enabled boolean;
  v_is_security_definer boolean;
  v_function_config text[];
begin
  -- All browser-exposed business tables retain RLS.
  foreach v_table in array array[
    'profiles', 'knowledge_folders', 'knowledge_documents', 'daily_records'
  ] loop
    select c.relrowsecurity
      into v_is_rls_enabled
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relname = v_table
       and c.relkind = 'r';

    if coalesce(v_is_rls_enabled, false) is not true then
      raise exception 'RLS must remain enabled on public.%', v_table;
    end if;

    foreach v_privilege in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE'] loop
      if has_table_privilege('anon', format('public.%I', v_table), v_privilege) then
        raise exception 'anon must not have % on public.%', v_privilege, v_table;
      end if;
    end loop;
  end loop;

  -- The owner role has only the CRUD permissions required by each UI table.
  foreach v_table in array array[
    'knowledge_folders', 'knowledge_documents', 'daily_records'
  ] loop
    foreach v_privilege in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE'] loop
      if not has_table_privilege('authenticated', format('public.%I', v_table), v_privilege) then
        raise exception 'authenticated is missing % on public.%', v_privilege, v_table;
      end if;
    end loop;
  end loop;

  foreach v_privilege in array array['SELECT', 'INSERT', 'UPDATE'] loop
    if not has_table_privilege('authenticated', 'public.profiles', v_privilege) then
      raise exception 'authenticated is missing % on public.profiles', v_privilege;
    end if;
  end loop;
  if has_table_privilege('authenticated', 'public.profiles', 'DELETE') then
    raise exception 'authenticated must not be able to delete profiles';
  end if;

  -- RLS does not constrain table-level TRUNCATE/REFERENCES/TRIGGER/MAINTAIN.
  foreach v_table in array array[
    'profiles', 'knowledge_folders', 'knowledge_documents', 'daily_records'
  ] loop
    foreach v_privilege in array array['TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN'] loop
      if has_table_privilege('authenticated', format('public.%I', v_table), v_privilege) then
        raise exception 'authenticated has unexpected % on public.%', v_privilege, v_table;
      end if;
    end loop;
  end loop;

  -- Every business table retains its owner-scoped four-command policy set.
  foreach v_table in array array[
    'knowledge_folders', 'knowledge_documents', 'daily_records'
  ] loop
    select count(*) into v_count
      from pg_policies
     where schemaname = 'public'
       and tablename = v_table
       and roles @> array['authenticated']::name[]
       and coalesce(qual, '') like '%auth.uid%'
       and (
         (cmd = 'SELECT' and qual is not null)
         or (cmd = 'INSERT' and with_check is not null)
         or (cmd = 'UPDATE' and qual is not null and with_check is not null)
         or (cmd = 'DELETE' and qual is not null)
       );
    if v_count <> 4 then
      raise exception 'Expected four owner-scoped CRUD policies on public.%, found %', v_table, v_count;
    end if;
  end loop;

  -- Private Realtime channels may read only their own user's Broadcast topic.
  select c.relrowsecurity into v_is_rls_enabled
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'realtime' and c.relname = 'messages';
  if coalesce(v_is_rls_enabled, false) is not true then
    raise exception 'RLS must remain enabled on realtime.messages';
  end if;

  if not exists (
    select 1 from pg_policies
     where schemaname = 'realtime'
       and tablename = 'messages'
       and policyname = 'zhi_xing_users_receive_own_table_changes'
       and cmd = 'SELECT'
       and coalesce(qual, '') like '%auth.uid%'
       and coalesce(qual, '') like '%topic%'
  ) then
    raise exception 'Missing user-scoped private Broadcast SELECT policy';
  end if;

  select count(*) into v_count
    from pg_trigger
   where not tgisinternal
     and tgname = 'zhi_xing_broadcast_changes'
     and tgrelid in (
       'public.knowledge_documents'::regclass,
       'public.knowledge_folders'::regclass,
       'public.daily_records'::regclass
     );
  if v_count <> 3 then
    raise exception 'Expected private change triggers on all three user-owned tables, found %', v_count;
  end if;

  select p.prosecdef, p.proconfig
    into v_is_security_definer, v_function_config
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app_private'
     and p.proname = 'broadcast_user_owned_changes';

  if coalesce(v_is_security_definer, false) is not true
     or not ('search_path=pg_catalog, realtime' = any(coalesce(v_function_config, array[]::text[]))) then
    raise exception 'Broadcast trigger function must be SECURITY DEFINER with a fixed search_path';
  end if;

  if has_schema_privilege('anon', 'app_private', 'USAGE')
     or has_schema_privilege('authenticated', 'app_private', 'USAGE')
     or has_schema_privilege('service_role', 'app_private', 'USAGE')
     or has_function_privilege('anon', 'app_private.broadcast_user_owned_changes()', 'EXECUTE')
     or has_function_privilege('authenticated', 'app_private.broadcast_user_owned_changes()', 'EXECUTE')
     or has_function_privilege('service_role', 'app_private.broadcast_user_owned_changes()', 'EXECUTE') then
    raise exception 'app_private broadcast trigger must not be directly exposed to API roles';
  end if;
end;
$test$;
