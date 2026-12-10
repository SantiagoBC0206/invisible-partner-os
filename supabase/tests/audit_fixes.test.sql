-- pgTAP regression tests for the 2.0.2 audit corrections.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap;

select plan(14);

-- Owner and workspace -------------------------------------------------------
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at)
values (
  '00000000-0000-0000-0000-000000000000',
  '10000000-0000-4000-8000-000000000001',
  'authenticated', 'authenticated', 'audit-owner@test.local',
  crypt('test-password', gen_salt('bf')), now()
);

select wm.workspace_id as ws
from workspace_members wm
where wm.user_id = '10000000-0000-4000-8000-000000000001'
\gset

update workspaces set base_currency = 'USD' where id = :'ws';

-- Private invitation: authorization must exist before the auth user. --------
insert into authorized_emails (email, workspace_id, role, invited_by)
values ('audit-viewer@test.local', :'ws', 'viewer', '10000000-0000-4000-8000-000000000001');

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at)
values (
  '00000000-0000-0000-0000-000000000000',
  '10000000-0000-4000-8000-000000000002',
  'authenticated', 'authenticated', 'audit-viewer@test.local',
  crypt('test-password', gen_salt('bf')), now()
);

select is(
  (select count(*)::int from workspace_members where workspace_id = :'ws'
     and user_id = '10000000-0000-4000-8000-000000000002'),
  1,
  'preauthorized invitation creates membership'
);
select isnt(
  (select consumed_at from authorized_emails where workspace_id = :'ws'
     and email = 'audit-viewer@test.local'),
  null,
  'invitation authorization is consumed'
);

-- Commercial fixtures -------------------------------------------------------
insert into creators (id, workspace_id, name, status)
values ('20000000-0000-4000-8000-000000000001', :'ws', 'Creador Auditoría', 'active');

insert into partnerships (
  id, workspace_id, creator_id, name, status, currency, operator_share_bps, creator_share_bps
) values (
  '20000000-0000-4000-8000-000000000002', :'ws',
  '20000000-0000-4000-8000-000000000001', 'Acuerdo Auditoría', 'active', 'USD', 4000, 6000
);

insert into products (id, workspace_id, partnership_id, name, status, currency)
values (
  '20000000-0000-4000-8000-000000000003', :'ws',
  '20000000-0000-4000-8000-000000000002', 'Producto Auditoría', 'live', 'USD'
);

-- Cancellation reverses the ledger and survives a resync. -------------------
select register_sale(
  :'ws', '20000000-0000-4000-8000-000000000003', 'approved', 10000, 'USD', 1000, 0,
  'hotmart', 'AUDIT-CANCEL', 'AUDIT-CANCEL-TX', 'Comprador', 'cancel@test.local',
  null, 1, '2026-01-20T12:00:00Z', 'pending', '{}'
) as cancel_sale
\gset

select update_sale_status(:'cancel_sale', 'canceled');

select is(
  (select count(*)::int from ledger_entries e
   where e.reference_type = 'sale' and e.reference_id = :'cancel_sale'
     and e.movement_type in ('sale_income','platform_fee','affiliate_fee')
     and e.reverses_entry_id is null
     and not exists (select 1 from ledger_entries r where r.reverses_entry_id = e.id)),
  0,
  'canceled sale has no active income or fee entries'
);

select is(
  (select (dashboard_summary(:'ws', '2026-01-01', '2026-01-31') -> 'kpis' ->> 'gross_cents')::bigint),
  0::bigint,
  'dashboard excludes the canceled sale'
);

select register_sale(
  :'ws', '20000000-0000-4000-8000-000000000003', 'approved', 10000, 'USD', 1000, 0,
  'hotmart', 'AUDIT-CANCEL', 'AUDIT-CANCEL-TX', 'Comprador', 'cancel@test.local',
  null, 1, '2026-01-20T12:00:00Z', 'pending', '{}'
);

select is(
  (select status from sales where id = :'cancel_sale'),
  'canceled'::sale_status,
  'resync does not reactivate a canceled sale'
);

-- Partial refunds are attributed to the month of each event. ----------------
select register_sale(
  :'ws', '20000000-0000-4000-8000-000000000003', 'approved', 10000, 'USD', 0, 0,
  'manual', 'AUDIT-REFUND', 'AUDIT-REFUND-TX', 'Comprador', 'refund@test.local',
  null, 1, '2026-01-10T12:00:00Z', 'pending', '{}'
) as refund_sale
\gset

select register_sale_refund(:'refund_sale', 1000, 'enero', null, '2026-01-20T12:00:00Z');
select register_sale_refund(:'refund_sale', 2000, 'febrero', null, '2026-02-20T12:00:00Z');

select is(
  (select count(*)::int from sale_refund_events where sale_id = :'refund_sale'),
  2,
  'each partial refund produces its own event'
);
select is(
  (select (dashboard_summary(:'ws', '2026-01-01', '2026-01-31') -> 'kpis' ->> 'refunds_cents')::bigint),
  1000::bigint,
  'January reports only the January refund'
);
select is(
  (select (dashboard_summary(:'ws', '2026-02-01', '2026-02-28') -> 'kpis' ->> 'refunds_cents')::bigint),
  2000::bigint,
  'February reports only the February refund'
);

-- Settlement payment and repaying after a void. ------------------------------
select register_sale(
  :'ws', '20000000-0000-4000-8000-000000000003', 'approved', 100000, 'USD', 0, 0,
  'manual', 'AUDIT-SETTLEMENT', 'AUDIT-SETTLEMENT-TX', 'Comprador', 'settle@test.local',
  null, 1, '2026-01-15T12:00:00Z', 'pending', '{}'
);

select create_settlement('20000000-0000-4000-8000-000000000002', '2026-01-01', '2026-02-28', 'auditoría') as settlement
\gset
select approve_settlement(:'settlement');

select id as audit_account from financial_accounts
where workspace_id = :'ws' and currency = 'USD' limit 1
\gset

select pay_settlement(:'settlement', :'audit_account', 'AUDIT-PAY-1');
select is(
  (select count(*)::int from payments where settlement_id = :'settlement' and status = 'posted'),
  1,
  'settlement payment creates one payment row'
);

select id as audit_payment from payments
where settlement_id = :'settlement' and status = 'posted' limit 1
\gset
select void_payment(:'audit_payment', 'prueba');
select is(
  (select status from settlements where id = :'settlement'),
  'approved'::settlement_status,
  'voiding a settlement payment returns it to approved'
);
select pay_settlement(:'settlement', :'audit_account', 'AUDIT-PAY-2');
select is(
  (select count(*)::int from ledger_entries e
   where e.reference_type = 'settlement' and e.reference_id = :'settlement'
     and e.reverses_entry_id is null
     and not exists (select 1 from ledger_entries r where r.reverses_entry_id = e.id)),
  1,
  'a settlement can be paid again after its payment is voided'
);

-- Offline idempotency --------------------------------------------------------
select create_expense(
  :'ws', 'Gasto IDEMP', 5000, 'USD', 'expense', :'audit_account', null, null, null,
  'operator', true, now(), null, '30000000-0000-4000-8000-000000000001'
);
select create_expense(
  :'ws', 'Gasto IDEMP', 5000, 'USD', 'expense', :'audit_account', null, null, null,
  'operator', true, now(), null, '30000000-0000-4000-8000-000000000001'
);
select is(
  (select count(*)::int from expenses where description = 'Gasto IDEMP'),
  1,
  'retried expense is idempotent'
);

select register_movement(
  :'ws', :'audit_account', 'inflow', 'adjustment', 3000, 'Movimiento IDEMP', null, now(),
  '30000000-0000-4000-8000-000000000002'
);
select register_movement(
  :'ws', :'audit_account', 'inflow', 'adjustment', 3000, 'Movimiento IDEMP', null, now(),
  '30000000-0000-4000-8000-000000000002'
);
select is(
  (select count(*)::int from ledger_entries where description = 'Movimiento IDEMP'),
  1,
  'retried movement is idempotent'
);

-- Explicit audit for the new modules. ---------------------------------------
select save_portfolio(:'ws', 'Cartera auditoría', 'USD', null, null) as portfolio
\gset
select is(
  (select count(*)::int from audit_log where entity_type = 'portfolios' and entity_id = :'portfolio'::text),
  1,
  'portfolio changes are audited'
);

select * from finish();
rollback;
