-- Revoke PostgreSQL's global default PUBLIC EXECUTE grant for future functions.
-- Per-schema default privileges cannot revoke the global PUBLIC default.
alter default privileges for role postgres
  revoke execute on functions from public;
