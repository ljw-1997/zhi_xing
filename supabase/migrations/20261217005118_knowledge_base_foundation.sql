create table public.knowledge_folders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint knowledge_folders_user_id_id_key unique (user_id, id)
);

create unique index knowledge_folders_user_name_unique
  on public.knowledge_folders (user_id, lower(name));

create table public.knowledge_documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  folder_id uuid,
  title text not null default '未命名笔记'
    check (char_length(btrim(title)) between 1 and 180),
  content_json jsonb not null default '{"type":"doc","content":[{"type":"paragraph"}]}'::jsonb
    check (jsonb_typeof(content_json) = 'object' and content_json ->> 'type' = 'doc'),
  summary text,
  tags text[] not null default '{}',
  is_favorite boolean not null default false,
  is_archived boolean not null default false,
  version bigint not null default 1 check (version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint knowledge_documents_folder_owner_fkey
    foreign key (user_id, folder_id)
    references public.knowledge_folders(user_id, id)
    on delete set null (folder_id)
);

create index knowledge_documents_user_updated_idx
  on public.knowledge_documents (user_id, updated_at desc);
create index knowledge_documents_user_folder_updated_idx
  on public.knowledge_documents (user_id, folder_id, updated_at desc);
create index knowledge_documents_tags_idx
  on public.knowledge_documents using gin (tags);

create or replace function public.touch_knowledge_folder()
returns trigger language plpgsql set search_path = pg_catalog
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.touch_knowledge_document()
returns trigger language plpgsql set search_path = pg_catalog
as $$
begin
  new.updated_at := now();
  if row(new.title, new.folder_id, new.content_json, new.summary, new.tags, new.is_favorite, new.is_archived)
     is distinct from
     row(old.title, old.folder_id, old.content_json, old.summary, old.tags, old.is_favorite, old.is_archived) then
    new.version := old.version + 1;
  end if;
  return new;
end;
$$;

create trigger knowledge_folders_touch_updated_at
before update on public.knowledge_folders
for each row execute function public.touch_knowledge_folder();
create trigger knowledge_documents_touch_updated_at
before update on public.knowledge_documents
for each row execute function public.touch_knowledge_document();

alter table public.knowledge_folders enable row level security;
alter table public.knowledge_documents enable row level security;

create policy "folders_select_own" on public.knowledge_folders
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "folders_insert_own" on public.knowledge_folders
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "folders_update_own" on public.knowledge_folders
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "folders_delete_own" on public.knowledge_folders
  for delete to authenticated using ((select auth.uid()) = user_id);

create policy "documents_select_own" on public.knowledge_documents
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "documents_insert_own" on public.knowledge_documents
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "documents_update_own" on public.knowledge_documents
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "documents_delete_own" on public.knowledge_documents
  for delete to authenticated using ((select auth.uid()) = user_id);

-- New public tables are not auto-exposed by the Supabase Data API.
-- Expose these two tables only to authenticated users, then rely on RLS per row.
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.knowledge_folders to authenticated;
grant select, insert, update, delete on public.knowledge_documents to authenticated;
revoke all on public.knowledge_folders from anon;
revoke all on public.knowledge_documents from anon;
