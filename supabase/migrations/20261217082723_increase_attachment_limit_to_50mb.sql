-- Raise only the private knowledge attachment bucket's per-file cap to 50 MiB.
-- Preserve its visibility, MIME allow-list and all existing Storage policies.
do $$
begin
  update storage.buckets
  set file_size_limit = 52428800
  where id = 'knowledge-attachments';

  if not found then
    raise exception 'knowledge-attachments bucket does not exist';
  end if;
end;
$$;
