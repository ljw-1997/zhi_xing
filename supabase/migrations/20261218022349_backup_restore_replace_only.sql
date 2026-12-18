-- Backup restore is intentionally replacement-only.
-- Validate before deleting, then replace all personal rows in the same transaction.
create or replace function public.restore_knowledge_snapshot(
  p_folders jsonb,
  p_documents jsonb,
  p_mode text
)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_user_id uuid := auth.uid();
  v_folder jsonb;
  v_document jsonb;
  v_source_folder_id uuid;
  v_target_folder_id uuid;
  v_target_document_id uuid;
  v_folder_map jsonb := '{}'::jsonb;
  v_name text;
  v_folder_count integer := 0;
  v_document_count integer := 0;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  -- Reject merge and null modes, including requests from older clients.
  if p_mode is distinct from 'replace' then
    raise exception 'Only replacement restore is supported';
  end if;

  if p_folders is null
     or jsonb_typeof(p_folders) <> 'array'
     or p_documents is null
     or jsonb_typeof(p_documents) <> 'array' then
    raise exception 'Restore payload must contain JSON arrays';
  end if;

  if jsonb_array_length(p_folders) > 20000
     or jsonb_array_length(p_documents) > 20000 then
    raise exception 'Restore payload exceeds record limit';
  end if;

  -- Clear first. These deletes and all inserts below are part of this
  -- single PostgreSQL function call/transaction: any later exception rolls
  -- the deletes back, so a failed import cannot leave a half-empty library.
  delete from public.knowledge_documents
   where user_id = v_user_id;

  delete from public.knowledge_folders
   where user_id = v_user_id;

  for v_folder in
    select value
      from pg_catalog.jsonb_array_elements(p_folders) as rows(value)
  loop
    v_source_folder_id := (v_folder->>'id')::uuid;

    if v_folder_map ? v_source_folder_id::text then
      raise exception 'Duplicate folder id in restore payload';
    end if;

    v_name := btrim(coalesce(v_folder->>'name', ''));
    if char_length(v_name) < 1 or char_length(v_name) > 60 then
      raise exception 'Invalid folder name in restore payload';
    end if;

    insert into public.knowledge_folders (
      id, user_id, name, created_at, updated_at
    )
    values (
      v_source_folder_id,
      v_user_id,
      v_name,
      coalesce(nullif(v_folder->>'created_at', '')::timestamptz, now()),
      coalesce(nullif(v_folder->>'updated_at', '')::timestamptz, now())
    );

    v_folder_map := v_folder_map ||
      pg_catalog.jsonb_build_object(v_source_folder_id::text, v_source_folder_id::text);
    v_folder_count := v_folder_count + 1;
  end loop;

  for v_document in
    select value
      from pg_catalog.jsonb_array_elements(p_documents) as rows(value)
  loop
    v_target_document_id := (v_document->>'id')::uuid;
    v_source_folder_id := null;
    v_target_folder_id := null;

    if nullif(v_document->>'folder_id', '') is not null then
      v_source_folder_id := (v_document->>'folder_id')::uuid;

      if not (v_folder_map ? v_source_folder_id::text) then
        raise exception 'Document refers to a folder missing from restore payload';
      end if;

      v_target_folder_id := (v_folder_map->>v_source_folder_id::text)::uuid;
    end if;

    insert into public.knowledge_documents (
      id, user_id, folder_id, title, content_json, summary, tags,
      is_favorite, is_archived, is_pinned, version, created_at, updated_at
    )
    values (
      v_target_document_id,
      v_user_id,
      v_target_folder_id,
      coalesce(v_document->>'title', '未命名笔记'),
      v_document->'content_json',
      v_document->>'summary',
      array(
        select pg_catalog.jsonb_array_elements_text(
          coalesce(v_document->'tags', '[]'::jsonb)
        )
      ),
      coalesce((v_document->>'is_favorite')::boolean, false),
      coalesce((v_document->>'is_archived')::boolean, false),
      coalesce((v_document->>'is_pinned')::boolean, false),
      greatest(1, coalesce((v_document->>'version')::bigint, 1)),
      coalesce(nullif(v_document->>'created_at', '')::timestamptz, now()),
      coalesce(nullif(v_document->>'updated_at', '')::timestamptz, now())
    );

    v_document_count := v_document_count + 1;
  end loop;

  return pg_catalog.jsonb_build_object(
    'folders_restored', v_folder_count,
    'documents_restored', v_document_count,
    'mode', 'replace'
  );
end;
$$;

revoke all on function public.restore_knowledge_snapshot(jsonb, jsonb, text)
  from public, anon;
grant execute on function public.restore_knowledge_snapshot(jsonb, jsonb, text)
  to authenticated;
