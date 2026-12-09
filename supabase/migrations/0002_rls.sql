-- ============================================================================
-- 0002 Row Level Security
-- Every table is deny-by-default. Writes to the ledger and settlements are
-- only possible through SECURITY DEFINER functions (0003).
-- ============================================================================

alter table profiles enable row level security;
alter table workspaces enable row level security;
alter table workspace_members enable row level security;
alter table app_settings enable row level security;
alter table creators enable row level security;
alter table partnerships enable row level security;
alter table partnership_versions enable row level security;
alter table products enable row level security;
alter table sales enable row level security;
alter table hotmart_events enable row level security;
alter table sync_runs enable row level security;
alter table expense_categories enable row level security;
alter table financial_accounts enable row level security;
alter table ledger_entries enable row level security;
alter table expenses enable row level security;
alter table settlements enable row level security;
alter table settlement_lines enable row level security;
alter table fx_rates enable row level security;
alter table documents enable row level security;
alter table audit_log enable row level security;
alter table security_events enable row level security;

-- ---------------------------------------------------------------------------
-- Membership helpers (SECURITY DEFINER avoids recursive RLS on members)
-- ---------------------------------------------------------------------------
create or replace function is_workspace_member(p_workspace uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from workspace_members
    where workspace_id = p_workspace and user_id = auth.uid()
  );
$$;

create or replace function has_workspace_role(p_workspace uuid, p_roles workspace_role[])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from workspace_members
    where workspace_id = p_workspace and user_id = auth.uid() and role = any (p_roles)
  );
$$;

create or replace function workspace_role_of(p_workspace uuid)
returns workspace_role language sql stable security definer set search_path = public as $$
  select role from workspace_members where workspace_id = p_workspace and user_id = auth.uid();
$$;

revoke all on function is_workspace_member(uuid) from public;
revoke all on function has_workspace_role(uuid, workspace_role[]) from public;
revoke all on function workspace_role_of(uuid) from public;
grant execute on function is_workspace_member(uuid) to authenticated;
grant execute on function has_workspace_role(uuid, workspace_role[]) to authenticated;
grant execute on function workspace_role_of(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Profiles
-- ---------------------------------------------------------------------------
create policy profiles_select on profiles for select to authenticated
using (
  id = auth.uid()
  or exists (
    select 1 from workspace_members me
    join workspace_members them on them.workspace_id = me.workspace_id
    where me.user_id = auth.uid() and them.user_id = profiles.id
  )
);
create policy profiles_update_self on profiles for update to authenticated
using (id = auth.uid()) with check (id = auth.uid());
create policy profiles_insert_self on profiles for insert to authenticated
with check (id = auth.uid());

-- ---------------------------------------------------------------------------
-- Workspaces & members
-- ---------------------------------------------------------------------------
create policy workspaces_select on workspaces for select to authenticated
using (is_workspace_member(id));
create policy workspaces_insert on workspaces for insert to authenticated
with check (created_by = auth.uid());
create policy workspaces_update on workspaces for update to authenticated
using (has_workspace_role(id, array['owner','admin']::workspace_role[]))
with check (has_workspace_role(id, array['owner','admin']::workspace_role[]));
create policy workspaces_delete on workspaces for delete to authenticated
using (has_workspace_role(id, array['owner']::workspace_role[]));

create policy members_select on workspace_members for select to authenticated
using (is_workspace_member(workspace_id));
create policy members_insert on workspace_members for insert to authenticated
with check (has_workspace_role(workspace_id, array['owner','admin']::workspace_role[]));
create policy members_update on workspace_members for update to authenticated
using (has_workspace_role(workspace_id, array['owner','admin']::workspace_role[]))
with check (has_workspace_role(workspace_id, array['owner','admin']::workspace_role[]));
create policy members_delete on workspace_members for delete to authenticated
using (has_workspace_role(workspace_id, array['owner','admin']::workspace_role[]));

create policy settings_select on app_settings for select to authenticated
using (is_workspace_member(workspace_id));
create policy settings_write on app_settings for all to authenticated
using (has_workspace_role(workspace_id, array['owner','admin']::workspace_role[]))
with check (has_workspace_role(workspace_id, array['owner','admin']::workspace_role[]));

-- ---------------------------------------------------------------------------
-- Business core
-- ---------------------------------------------------------------------------
create policy creators_select on creators for select to authenticated
using (is_workspace_member(workspace_id));
create policy creators_insert on creators for insert to authenticated
with check (has_workspace_role(workspace_id, array['owner','admin','operator']::workspace_role[]));
create policy creators_update on creators for update to authenticated
using (has_workspace_role(workspace_id, array['owner','admin','operator']::workspace_role[]))
with check (has_workspace_role(workspace_id, array['owner','admin','operator']::workspace_role[]));
create policy creators_delete on creators for delete to authenticated
using (has_workspace_role(workspace_id, array['owner','admin']::workspace_role[]));

create policy partnerships_select on partnerships for select to authenticated
using (is_workspace_member(workspace_id));
create policy partnerships_insert on partnerships for insert to authenticated
with check (has_workspace_role(workspace_id, array['owner','admin','operator']::workspace_role[]));
create policy partnerships_update on partnerships for update to authenticated
using (has_workspace_role(workspace_id, array['owner','admin','operator']::workspace_role[]))
with check (has_workspace_role(workspace_id, array['owner','admin','operator']::workspace_role[]));
create policy partnerships_delete on partnerships for delete to authenticated
using (has_workspace_role(workspace_id, array['owner','admin']::workspace_role[]));

create policy versions_select on partnership_versions for select to authenticated
using (is_workspace_member(workspace_id));
create policy versions_write on partnership_versions for all to authenticated
using (has_workspace_role(workspace_id, array['owner','admin','operator']::workspace_role[]))
with check (has_workspace_role(workspace_id, array['owner','admin','operator']::workspace_role[]));

create policy products_select on products for select to authenticated
using (is_workspace_member(workspace_id));
create policy products_insert on products for insert to authenticated
with check (has_workspace_role(workspace_id, array['owner','admin','operator']::workspace_role[]));
create policy products_update on products for update to authenticated
using (has_workspace_role(workspace_id, array['owner','admin','operator']::workspace_role[]))
with check (has_workspace_role(workspace_id, array['owner','admin','operator']::workspace_role[]));
create policy products_delete on products for delete to authenticated
using (has_workspace_role(workspace_id, array['owner','admin']::workspace_role[]));

create policy sales_select on sales for select to authenticated
using (is_workspace_member(workspace_id));
create policy sales_insert on sales for insert to authenticated
with check (has_workspace_role(workspace_id, array['owner','admin','operator']::workspace_role[]));
create policy sales_update on sales for update to authenticated
using (has_workspace_role(workspace_id, array['owner','admin','operator']::workspace_role[]))
with check (has_workspace_role(workspace_id, array['owner','admin','operator']::workspace_role[]));
create policy sales_delete on sales for delete to authenticated
using (has_workspace_role(workspace_id, array['owner']::workspace_role[]));

-- ---------------------------------------------------------------------------
-- Finance
-- ---------------------------------------------------------------------------
create policy categories_all on expense_categories for all to authenticated
using (is_workspace_member(workspace_id))
with check (has_workspace_role(workspace_id, array['owner','admin','operator']::workspace_role[]));

create policy accounts_select on financial_accounts for select to authenticated
using (is_workspace_member(workspace_id));
create policy accounts_write on financial_accounts for all to authenticated
using (has_workspace_role(workspace_id, array['owner','admin','operator']::workspace_role[]))
with check (has_workspace_role(workspace_id, array['owner','admin','operator']::workspace_role[]));

create policy ledger_select on ledger_entries for select to authenticated
using (is_workspace_member(workspace_id));
-- No INSERT/UPDATE/DELETE policies: writes only through post_ledger_entry().

create policy expenses_select on expenses for select to authenticated
using (is_workspace_member(workspace_id));
create policy expenses_insert on expenses for insert to authenticated
with check (has_workspace_role(workspace_id, array['owner','admin','operator']::workspace_role[]));
create policy expenses_update on expenses for update to authenticated
using (has_workspace_role(workspace_id, array['owner','admin','operator']::workspace_role[]))
with check (has_workspace_role(workspace_id, array['owner','admin','operator']::workspace_role[]));
-- No DELETE policy: an expense with a ledger entry is part of the audit trail.

create policy settlements_select on settlements for select to authenticated
using (is_workspace_member(workspace_id));
-- Writes only through settlement functions.

create policy settlement_lines_select on settlement_lines for select to authenticated
using (exists (
  select 1 from settlements s
  where s.id = settlement_lines.settlement_id and is_workspace_member(s.workspace_id)
));

create policy fx_select on fx_rates for select to authenticated
using (is_workspace_member(workspace_id));
create policy fx_write on fx_rates for all to authenticated
using (has_workspace_role(workspace_id, array['owner','admin','operator']::workspace_role[]))
with check (has_workspace_role(workspace_id, array['owner','admin','operator']::workspace_role[]));

create policy documents_select on documents for select to authenticated
using (is_workspace_member(workspace_id));
create policy documents_write on documents for all to authenticated
using (has_workspace_role(workspace_id, array['owner','admin','operator']::workspace_role[]))
with check (has_workspace_role(workspace_id, array['owner','admin','operator']::workspace_role[]));

create policy hotmart_events_select on hotmart_events for select to authenticated
using (is_workspace_member(workspace_id));

create policy sync_runs_select on sync_runs for select to authenticated
using (is_workspace_member(workspace_id));

create policy audit_select on audit_log for select to authenticated
using (is_workspace_member(workspace_id));

create policy security_events_select on security_events for select to authenticated
using (has_workspace_role(workspace_id, array['owner','admin']::workspace_role[]));

-- ---------------------------------------------------------------------------
-- Account balances (RLS-aware view)
-- ---------------------------------------------------------------------------
create or replace view account_balances
with (security_invoker = true) as
select
  a.id as account_id,
  a.workspace_id,
  a.name,
  a.kind,
  a.currency,
  a.opening_balance_cents,
  coalesce(sum(case when e.direction = 'inflow' then e.amount_cents else -e.amount_cents end), 0)::bigint as movement_cents,
  (a.opening_balance_cents + coalesce(sum(case when e.direction = 'inflow' then e.amount_cents else -e.amount_cents end), 0))::bigint as balance_cents,
  max(e.occurred_at) as last_movement_at
from financial_accounts a
left join ledger_entries e on e.account_id = a.id
group by a.id;

revoke all on account_balances from public;
grant select on account_balances to authenticated;
