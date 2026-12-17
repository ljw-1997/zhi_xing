-- Clear the remaining UPDATE default grant on sequences in public.
-- The previous hardening migration removed USAGE and SELECT; PostgreSQL keeps
-- UPDATE when only those two privileges are revoked.
begin;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated, service_role;
commit;
