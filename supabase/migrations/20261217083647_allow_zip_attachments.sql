-- Allow ZIP files as normal private knowledge attachments.
-- Preserve bucket privacy, 50 MiB cap, existing MIME types and all Storage policies.
do $$
begin
  update storage.buckets
  set allowed_mime_types = case
    when allowed_mime_types is null then array['application/zip']::text[]
    when 'application/zip' = any(allowed_mime_types) then allowed_mime_types
    else array_append(allowed_mime_types, 'application/zip')
  end
  where id = 'knowledge-attachments';

  if not found then
    raise exception 'knowledge-attachments bucket does not exist';
  end if;
end;
$$;
