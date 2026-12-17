-- Harden the exposed public API surface.
begin;
revoke all privileges on table public.profiles from anon;
revoke delete on table public.profiles from authenticated;
grant select, insert, update on table public.profiles to authenticated;
alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  revoke execute on functions from anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  revoke usage, select on sequences from anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  revoke execute on functions from public;
revoke all on function public.touch_knowledge_folder() from public, anon, authenticated, service_role;
revoke all on function public.touch_knowledge_document() from public, anon, authenticated, service_role;
commit;
