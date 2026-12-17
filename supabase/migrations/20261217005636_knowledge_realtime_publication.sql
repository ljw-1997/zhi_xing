-- Add the knowledge tables to the existing Supabase Realtime publication.
alter publication supabase_realtime add table public.knowledge_folders;
alter publication supabase_realtime add table public.knowledge_documents;
