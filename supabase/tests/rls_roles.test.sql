-- pgTAP RLS and role tests with real request JWT claims.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap;

select plan(8);

-- Users and workspaces ------------------------------------------------------
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at)
values (
  '00000000-0000-0000-0000-000000000000',
  '40000000-0000-4000-8000-000000000001',
  'authenticated', 'authenticated', 'rls-owner@test.local',
  crypt('test-password', gen_salt('bf')), now()
);

select wm.workspace_id as ws_a
from workspace_members wm
where wm.user_id = '40000000-0000-4000-8000-000000000001'
\gset

insert into authorized_emails (email, workspace_id, role, invited_by)
values
  ('rls-viewer@test.local', :'ws_a', 'viewer', '40000000-0000-4000-8000-000000000001'),
  ('rls-operator@test.local', :'ws_a', 'operator', '40000000-0000-4000-8000-000000000001');

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at)
values
  (
    '00000000-0000-0000-0000-000000000000',
    '40000000-0000-4000-8000-000000000002',
    'authenticated', 'authenticated', 'rls-viewer@test.local',
    crypt('test-password', gen_salt('bf')), now()
  ),
  (
    '00000000-0000-0000-0000-000000000000',
    '40000000-0000-4000-8000-000000000003',
    'authenticated', 'authenticated', 'rls-operator@test.local',
    crypt('test-password', gen_salt('bf')), now()
  );

insert into workspaces (id, name, base_currency, created_by)
values ('50000000-0000-4000-8000-000000000001', 'Workspace B', 'USD',
  '40000000-0000-4000-8000-000000000001');

insert into authorized_emails (email, workspace_id, role, invited_by)
values ('rls-other@test.local', '50000000-0000-4000-8000-000000000001', 'owner',
  '40000000-0000-4000-8000-000000000001');

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at)
values (
  '00000000-0000-0000-0000-000000000000',
  '40000000-0000-4000-8000-000000000004',
  'authenticated', 'authenticated', 'rls-other@test.local',
  crypt('test-password', gen_salt('bf')), now()
);

insert into sales (
  id, workspace_id, source, external_id, status, gross_cents, currency, sale_date, approved_at
) values (
  '60000000-0000-4000-8000-000000000001', :'ws_a', 'manual', 'RLS-SALE', 'approved',
  10000, 'USD', now(), now()
);

-- Viewer -------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claim.sub', '40000000-0000-4000-8000-000000000002', true);
select set_config('request.jwt.claims',
  '{"sub":"40000000-0000-4000-8000-000000000002","role":"authenticated"}', true);

select is(
  (select count(*)::int from workspaces),
  1,
  'viewer only sees the workspace where they are a member'
);
select is(
  (select count(*)::int from sales where id = '60000000-0000-4000-8000-000000000001'),
  1,
  'viewer can read their workspace sale'
);
select throws_ok(
  format('select create_expense(%L, %L, 1000, %L, %L, null, null, null, null, %L, true, now(), null, null)',
    :'ws_a', 'No permitido', 'USD', 'expense', 'operator'),
  '42501', 'Tu rol no permite modificar información financiera.',
  'viewer cannot create expenses'
);
select throws_ok(
  format('select safe_delete(%L, %L, %L, %L)', :'ws_a', 'product',
    '60000000-0000-4000-8000-000000000001', 'viewer'),
  '42501', 'Tu rol no permite modificar información financiera.',
  'viewer cannot use safe_delete'
);

reset role;

-- Operator -----------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claim.sub', '40000000-0000-4000-8000-000000000003', true);
select set_config('request.jwt.claims',
  '{"sub":"40000000-0000-4000-8000-000000000003","role":"authenticated"}', true);

select lives_ok(
  format('select create_expense(%L, %L, 1000, %L, %L, null, null, null, null, %L, true, now(), null, null)',
    :'ws_a', 'Gasto operador', 'USD', 'expense', 'operator'),
  'operator can create expenses in the workspace'
);

reset role;

-- Other workspace owner -----------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claim.sub', '40000000-0000-4000-8000-000000000004', true);
select set_config('request.jwt.claims',
  '{"sub":"40000000-0000-4000-8000-000000000004","role":"authenticated"}', true);

select is(
  (select count(*)::int from workspaces),
  1,
  'other owner only sees their own workspace'
);
select is(
  (select count(*)::int from sales where id = '60000000-0000-4000-8000-000000000001'),
  0,
  'other owner cannot see a foreign workspace sale'
);
select throws_ok(
  format('select dashboard_summary(%L, current_date, current_date)', :'ws_a'),
  '42501', 'No tienes acceso a este espacio de trabajo.',
  'other owner cannot query a foreign dashboard'
);

reset role;
select * from finish();
rollback;
