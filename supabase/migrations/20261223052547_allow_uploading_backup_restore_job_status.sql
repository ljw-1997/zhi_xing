alter table public.backup_restore_jobs
  drop constraint backup_restore_jobs_status_check;

alter table public.backup_restore_jobs
  add constraint backup_restore_jobs_status_check
  check (status in ('uploading', 'committing', 'committed', 'cleanup-only'));
