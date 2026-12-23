begin;

create table public.backup_restore_jobs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  stage_prefix text not null,
  files jsonb not null default '[]'::jsonb,
  original_paths text[] not null default '{}'::text[],
  status text not null default 'cleanup-only',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint backup_restore_jobs_stage_prefix_check
    check (stage_prefix like user_id::text || '/.zhi-xing-stage-%'),
  constraint backup_restore_jobs_files_check
    check (jsonb_typeof(files) = 'array' and jsonb_array_length(files) <= 10000),
  constraint backup_restore_jobs_original_paths_check
    check (coalesce(array_length(original_paths, 1), 0) <= 10000),
  constraint backup_restore_jobs_status_check
    check (status in ('committing', 'committed', 'cleanup-only'))
);

alter table public.backup_restore_jobs enable row level security;

create policy backup_restore_jobs_select_own
  on public.backup_restore_jobs for select to authenticated
  using ((select auth.uid()) = user_id);

create policy backup_restore_jobs_insert_own
  on public.backup_restore_jobs for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy backup_restore_jobs_update_own
  on public.backup_restore_jobs for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy backup_restore_jobs_delete_own
  on public.backup_restore_jobs for delete to authenticated
  using ((select auth.uid()) = user_id);

revoke all on public.backup_restore_jobs from public, anon;
grant select, insert, update, delete on public.backup_restore_jobs to authenticated;

create or replace function public.touch_backup_restore_job()
returns trigger
language plpgsql
set search_path = pg_catalog
as $function$
begin
  new.updated_at := now();
  return new;
end;
$function$;

revoke all on function public.touch_backup_restore_job() from public, anon, authenticated, service_role;

create trigger backup_restore_jobs_touch_updated_at
before update on public.backup_restore_jobs
for each row execute function public.touch_backup_restore_job();

commit;
