-- Read-only assertions for the durable backup restore journal.
do $test$
declare
  v_rls boolean;
  v_count integer;
  v_function_config text[];
  v_is_security_definer boolean;
  v_policy text;
  v_cmd text;
begin
  select c.relrowsecurity
    into v_rls
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname = 'backup_restore_jobs'
     and c.relkind = 'r';

  if coalesce(v_rls, false) is not true then
    raise exception 'backup_restore_jobs must have RLS enabled';
  end if;

  foreach v_cmd in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE'] loop
    if has_table_privilege('anon', 'public.backup_restore_jobs', v_cmd) then
      raise exception 'anon unexpectedly has % on backup_restore_jobs', v_cmd;
    end if;
    if not has_table_privilege('authenticated', 'public.backup_restore_jobs', v_cmd) then
      raise exception 'authenticated is missing % on backup_restore_jobs', v_cmd;
    end if;
  end loop;

  foreach v_cmd in array array['TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN'] loop
    if has_table_privilege('authenticated', 'public.backup_restore_jobs', v_cmd) then
      raise exception 'authenticated unexpectedly has % on backup_restore_jobs', v_cmd;
    end if;
  end loop;

  foreach v_policy in array array[
    'backup_restore_jobs_select_own',
    'backup_restore_jobs_insert_own',
    'backup_restore_jobs_update_own',
    'backup_restore_jobs_delete_own'
  ] loop
    select count(*) into v_count
      from pg_policies
     where schemaname = 'public'
       and tablename = 'backup_restore_jobs'
       and policyname = v_policy
       and roles @> array['authenticated']::name[]
       and (
         (cmd = 'SELECT' and coalesce(qual, '') like '%auth.uid%')
         or (cmd = 'INSERT' and coalesce(with_check, '') like '%auth.uid%')
         or (cmd = 'UPDATE' and coalesce(qual, '') like '%auth.uid%' and coalesce(with_check, '') like '%auth.uid%')
         or (cmd = 'DELETE' and coalesce(qual, '') like '%auth.uid%')
       );
    if v_count <> 1 then
      raise exception 'Missing or invalid owner-scoped policy: %', v_policy;
    end if;
  end loop;

  select p.prosecdef, p.proconfig
    into v_is_security_definer, v_function_config
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname = 'touch_backup_restore_job';

  if coalesce(v_is_security_definer, false) is true
     or not ('search_path=pg_catalog' = any(coalesce(v_function_config, array[]::text[]))) then
    raise exception 'touch_backup_restore_job must be SECURITY INVOKER with a fixed search_path';
  end if;

  if has_function_privilege('anon', 'public.touch_backup_restore_job()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.touch_backup_restore_job()', 'EXECUTE')
     or has_function_privilege('service_role', 'public.touch_backup_restore_job()', 'EXECUTE') then
    raise exception 'Trigger function must not be directly executable by API roles';
  end if;

  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.backup_restore_jobs'::regclass
       and conname = 'backup_restore_jobs_status_check'
       and pg_get_constraintdef(oid) like '%uploading%'
  ) then
    raise exception 'backup_restore_jobs must allow the uploading state';
  end if;
end;
$test$;
