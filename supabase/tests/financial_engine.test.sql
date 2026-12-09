-- pgTAP integration tests for the financial engine.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap;

select plan(15);

-- Fixtures ------------------------------------------------------------------
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at)
values (
  '00000000-0000-0000-0000-000000000000',
  '00000000-0000-0000-0000-0000000000a1',
  'authenticated', 'authenticated', 'owner@test.local',
  crypt('test-password', gen_salt('bf')), now()
);

insert into workspaces (id, name, base_currency, created_by)
values ('00000000-0000-0000-0000-0000000000b1', 'Test', 'USD', '00000000-0000-0000-0000-0000000000a1');

insert into creators (id, workspace_id, name)
values ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000b1', 'Creador Test');

insert into partnerships (
  id, workspace_id, creator_id, name, status, currency,
  operator_share_bps, creator_share_bps, capital_operator_cents, capital_creator_cents
) values (
  '00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000b1',
  '00000000-0000-0000-0000-0000000000c1', 'Acuerdo', 'active', 'USD', 4000, 6000, 100000, 0
);

insert into partnership_versions (
  id, workspace_id, partnership_id, version, effective_from,
  operator_share_bps, creator_share_bps, is_current
) values (
  '00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000b1',
  '00000000-0000-0000-0000-0000000000d1', 1, current_date - 30, 4000, 6000, true
);

insert into products (id, workspace_id, partnership_id, name, currency, status)
values (
  '00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000b1',
  '00000000-0000-0000-0000-0000000000d1', 'Curso', 'USD', 'live'
);

-- 10.500 gross - 500 fee = 10.000 net
insert into sales (
  id, workspace_id, product_id, source, external_id, status,
  gross_cents, currency, fee_cents, affiliate_cents, sale_date, approved_at
) values (
  '00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000b1',
  '00000000-0000-0000-0000-0000000000f1', 'manual', 'T-1', 'approved',
  1050000, 'USD', 50000, 0, now(), now()
);

-- Partial refunds require a verified cumulative amount; cancellation is not a cash refund.
insert into sales (
  workspace_id, product_id, source, external_id, status, gross_cents, currency, raw
) values (
  '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000f1',
  'hotmart', 'T-PARTIAL', 'partially_refunded', 10000, 'USD',
  '{"ipo_refund_amount_cents":"2500"}'::jsonb
);
select is((select refund_cents from sales where external_id = 'T-PARTIAL'), 2500::bigint,
  'partial refund stores only the verified cumulative amount');

insert into sales (
  workspace_id, product_id, source, external_id, status, gross_cents, currency
) values (
  '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000f1',
  'hotmart', 'T-CANCEL', 'canceled', 10000, 'USD'
);
select is((select refund_cents from sales where external_id = 'T-CANCEL'), 0::bigint,
  'cancellation does not create a refund amount');

insert into expenses (
  workspace_id, partnership_id, description, amount_cents, currency,
  paid_by, deductible, incurred_at, kind
) values (
  '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000d1',
  'Publicidad', 200000, 'USD', 'operator', true, now(), 'expense'
);

insert into financial_accounts (id, workspace_id, name, kind, currency, opening_balance_cents)
values ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000b1', 'Banco', 'bank', 'USD', 5000000);

-- Preview -------------------------------------------------------------------
select is((settlement_preview('00000000-0000-0000-0000-0000000000d1', current_date, current_date) ->> 'net_sales_cents')::bigint,
  1000000::bigint, 'net sales = 10.000 USD');

select is((settlement_preview('00000000-0000-0000-0000-0000000000d1', current_date, current_date) ->> 'deductible_expenses_cents')::bigint,
  200000::bigint, 'deductible expenses = 2.000 USD');

select is((settlement_preview('00000000-0000-0000-0000-0000000000d1', current_date, current_date) ->> 'capital_recovery_cents')::bigint,
  100000::bigint, 'capital recovery = 1.000 USD');

select is((settlement_preview('00000000-0000-0000-0000-0000000000d1', current_date, current_date) ->> 'distributable_cents')::bigint,
  700000::bigint, 'distributable = 7.000 USD');

select is((settlement_preview('00000000-0000-0000-0000-0000000000d1', current_date, current_date) ->> 'operator_share_cents')::bigint,
  280000::bigint, 'operator share 40% = 2.800 USD');

select is((settlement_preview('00000000-0000-0000-0000-0000000000d1', current_date, current_date) ->> 'creator_share_cents')::bigint,
  420000::bigint, 'creator share 60% = 4.200 USD');

select is((settlement_preview('00000000-0000-0000-0000-0000000000d1', current_date, current_date) ->> 'operator_total_cents')::bigint,
  480000::bigint, 'operator total includes 2.000 reimbursement');

select is((settlement_preview('00000000-0000-0000-0000-0000000000d1', current_date, current_date) ->> 'creator_total_cents')::bigint,
  420000::bigint, 'creator total payable');

select is(
  (select sum((line ->> 'operator_cents')::bigint + (line ->> 'creator_cents')::bigint)
   from jsonb_array_elements(settlement_preview('00000000-0000-0000-0000-0000000000d1', current_date, current_date) -> 'lines') line),
  700000::bigint, 'lines add up to the distributable pool without rounding loss');

-- Lifecycle ----------------------------------------------------------------
select create_settlement('00000000-0000-0000-0000-0000000000d1', current_date, current_date, 'cierre') as sid \gset
select is((select status from settlements where id = :'sid'), 'draft', 'settlement starts as draft');
select approve_settlement(:'sid');
select is((select status from settlements where id = :'sid'), 'approved', 'settlement is approved');
select lives_ok(
  format('select pay_settlement(%L, %L, %L)', :'sid', '00000000-0000-0000-0000-0000000000a2', 'REF-1'),
  'settlement can be paid once'
);
select throws_ok(
  format('select pay_settlement(%L, %L, %L)', :'sid', '00000000-0000-0000-0000-0000000000a2', 'REF-2'),
  'P0001', 'Esta liquidación ya tiene un pago registrado.', 'second payment is blocked'
);

select * from finish();
rollback;
