-- ============================================================================
-- 0006 Explicit API grants
-- RLS decides which rows are visible/writable; grants decide whether the role
-- can reach the table at all. Keeping them explicit makes the security model
-- independent from project-level default privileges.
-- ============================================================================

grant usage on schema public to authenticated, service_role;

grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;

alter default privileges in schema public
  grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public
  grant usage, select on sequences to authenticated;
alter default privileges in schema public
  grant all privileges on tables to service_role;
alter default privileges in schema public
  grant all privileges on sequences to service_role;

revoke all on table audit_log from authenticated;
grant select on table audit_log to authenticated;

-- Financial records are written only through SECURITY DEFINER functions.
revoke insert, update, delete on table sales from authenticated;
revoke insert, update, delete on table expenses from authenticated;
