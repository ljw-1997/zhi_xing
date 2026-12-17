-- 知行第一阶段基础迁移：个人资料 + 私有附件桶。

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
grant usage on schema public to authenticated;
grant select, insert, update on table public.profiles to authenticated;

create policy "profiles_select_own"
  on public.profiles for select to authenticated
  using ((select auth.uid()) = id);

create policy "profiles_insert_own"
  on public.profiles for insert to authenticated
  with check ((select auth.uid()) = id);

create policy "profiles_update_own"
  on public.profiles for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- 对象路径约定为 <auth.uid()>/<文件名>，桶不可公开读取。
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'knowledge-attachments',
  'knowledge-attachments',
  false,
  20971520,
  array[
    'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif',
    'application/pdf', 'text/plain', 'text/markdown', 'text/csv',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ]
)
on conflict (id) do update set
  name = excluded.name,
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "knowledge_attachments_select_own"
  on storage.objects for select to authenticated
  using (bucket_id = 'knowledge-attachments' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "knowledge_attachments_insert_own"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'knowledge-attachments' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "knowledge_attachments_update_own"
  on storage.objects for update to authenticated
  using (bucket_id = 'knowledge-attachments' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'knowledge-attachments' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "knowledge_attachments_delete_own"
  on storage.objects for delete to authenticated
  using (bucket_id = 'knowledge-attachments' and (storage.foldername(name))[1] = (select auth.uid())::text);
