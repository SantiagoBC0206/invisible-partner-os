import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { citext } from '@electric-sql/pglite/contrib/citext';

const db = new PGlite({ extensions: { pgcrypto, citext } });

await db.exec(`
  create role anon;
  create role authenticated;
  create role service_role;
  create schema auth;
  create table auth.users (
    id uuid primary key,
    email text,
    raw_user_meta_data jsonb default '{}'::jsonb,
    created_at timestamptz default now()
  );
  create table auth.mfa_factors (
    id uuid primary key default gen_random_uuid(),
    user_id uuid,
    status text default 'unverified',
    factor_type text default 'totp',
    created_at timestamptz default now()
  );
  create or replace function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  create or replace function auth.jwt() returns jsonb language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
  $$;
`);

for (const file of fs.readdirSync('supabase/migrations').filter((name) => name.endsWith('.sql')).sort()) {
  await db.exec(fs.readFileSync(path.join('supabase/migrations', file), 'utf8'));
}

const OWNER = '11111111-1111-4111-8111-111111111111';
const OTHER_OWNER = '22222222-2222-4222-8222-222222222222';
const VIEWER = '33333333-3333-4333-8333-333333333333';
const OPERATOR = '44444444-4444-4444-8444-444444444444';
const UNINVITED = '55555555-5555-4555-8555-555555555555';

async function q(sql, params = []) {
  return db.query(sql, params);
}

async function one(sql, params = []) {
  const result = await q(sql, params);
  return result.rows[0];
}

async function useUser(userId) {
  await q("select set_config('request.jwt.claim.sub', $1, false)", [userId]);
  await q("select set_config('request.jwt.claims', $1, false)", [
    JSON.stringify({ sub: userId, role: 'authenticated', aud: 'authenticated' }),
  ]);
}

async function expectError(sql, params, code, contains) {
  try {
    await q(sql, params);
    assert.fail(`Se esperaba un error ${code}`);
  } catch (error) {
    assert.equal(error.code, code, error.message);
    if (contains) assert.match(error.message, new RegExp(contains, 'i'));
  }
}

function json(value) {
  return typeof value === 'string' ? JSON.parse(value) : value;
}

await useUser(OWNER);
await q('insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)', [
  OWNER,
  'owner@audit.test',
  JSON.stringify({ full_name: 'Owner Audit' }),
]);

const workspaceId = (await one("select workspace_id from workspace_members where user_id = $1", [OWNER])).workspace_id;
await q("update workspaces set base_currency = 'USD' where id = $1", [workspaceId]);
await q(
  "insert into fx_rates (workspace_id, base_currency, quote_currency, rate, source, effective_date) values ($1, 'USD', 'COP', 4000, 'trm', current_date)",
  [workspaceId],
);

// ---------------------------------------------------------------------------
// Invitaciones privadas: preautorización antes de crear la cuenta Auth.
// ---------------------------------------------------------------------------
await q(
  "insert into authorized_emails (email, workspace_id, role, invited_by) values ($1, $2, 'viewer', $3)",
  ['viewer@audit.test', workspaceId, OWNER],
);
await q('insert into auth.users (id, email) values ($1, $2)', [VIEWER, 'viewer@audit.test']);
assert.equal(
  (
    await one('select count(*)::int as n from workspace_members where workspace_id = $1 and user_id = $2', [
      workspaceId,
      VIEWER,
    ])
  ).n,
  1,
  'La invitación preautorizada debe crear la membresía al crear la cuenta.',
);
assert.ok(
  (await one('select consumed_at from authorized_emails where email = $1', ['viewer@audit.test'])).consumed_at,
  'La autorización debe quedar consumida.',
);

await q(
  "insert into authorized_emails (email, workspace_id, role, invited_by) values ($1, $2, 'operator', $3)",
  ['operator@audit.test', workspaceId, OWNER],
);
await q('insert into auth.users (id, email) values ($1, $2)', [OPERATOR, 'operator@audit.test']);

await expectError(
  'insert into auth.users (id, email) values ($1, $2)',
  [UNINVITED, 'uninvited@audit.test'],
  '42501',
  'registro es privado',
);
console.log('OK invitaciones privadas');

// ---------------------------------------------------------------------------
// Segundo workspace y aislamiento RLS con claims/JWT.
// ---------------------------------------------------------------------------
const workspaceB = (
  await q("insert into workspaces (name, base_currency, created_by) values ('Negocio B', 'USD', $1) returning id", [
    OWNER,
  ])
).rows[0].id;
const foreignAccount = (
  await q(
    "insert into financial_accounts (workspace_id, name, kind, currency) values ($1, 'Banco B', 'bank', 'USD') returning id",
    [workspaceB],
  )
).rows[0].id;
const foreignCreator = (
  await q("insert into creators (workspace_id, name, status) values ($1, 'Creador B', 'active') returning id", [
    workspaceB,
  ])
).rows[0].id;
await q(
  "insert into authorized_emails (email, workspace_id, role, invited_by) values ($1, $2, 'owner', $3)",
  ['other@audit.test', workspaceB, OWNER],
);
await q('insert into auth.users (id, email) values ($1, $2)', [OTHER_OWNER, 'other@audit.test']);

const creator = (
  await q(
    "insert into creators (workspace_id, name, email, status) values ($1, 'Creador Audit', 'creator@audit.test', 'active') returning id",
    [workspaceId],
  )
).rows[0].id;
const partnership = (
  await q(
    "insert into partnerships (workspace_id, creator_id, name, status, currency, operator_share_bps, creator_share_bps) values ($1, $2, 'Acuerdo Audit', 'active', 'USD', 4000, 6000) returning id",
    [workspaceId, creator],
  )
).rows[0].id;
const product = (
  await q(
    "insert into products (workspace_id, partnership_id, name, status, currency) values ($1, $2, 'Producto Audit', 'live', 'USD') returning id",
    [workspaceId, partnership],
  )
).rows[0].id;

await expectError(
  "select create_expense($1, 'Cuenta ajena', 1000, 'USD', 'expense', $2, null, null, null, 'operator', true, now(), null, null)",
  [workspaceId, foreignAccount],
  '22023',
  'no pertenece',
);
await expectError(
  "select create_payable($1, 'creator', 'Creador B', 'Prueba', 1000, 'USD', null, $2, null)",
  [workspaceId, foreignCreator],
  '22023',
  'no pertenece',
);
console.log('OK validación de referencias por workspace');

// ---------------------------------------------------------------------------
// pay_settlement: pago, bloqueo del segundo pago, anulación y repago.
// ---------------------------------------------------------------------------
const settlementSale = (
  await q(
    "select register_sale($1, $2, 'approved', 100000, 'USD', 10000, 0, 'manual', 'SETTLE-1', 'SETTLE-TX', 'Comprador', 'buyer@audit.test', null, 1, '2026-01-15T12:00:00Z', 'pending', '{}') as id",
    [workspaceId, product],
  )
).rows[0].id;
const settlementId = (
  await q("select create_settlement($1, '2026-01-01', '2026-01-31', 'Auditoría') as id", [partnership])
).rows[0].id;
await q('select approve_settlement($1)', [settlementId]);
const usdAccount = (
  await q(
    "insert into financial_accounts (workspace_id, name, kind, currency) values ($1, 'Banco USD Audit', 'bank', 'USD') returning id",
    [workspaceId],
  )
).rows[0].id;
const firstPaymentEntry = (
  await q("select pay_settlement($1, $2, 'PAY-1') as id", [settlementId, usdAccount])
).rows[0].id;
assert.ok(firstPaymentEntry, 'El pago de una liquidación debe crear un asiento.');
assert.equal((await one('select status from settlements where id = $1', [settlementId])).status, 'paid');
assert.equal(
  (
    await one('select count(*)::int as n from payments where settlement_id = $1 and status = \'posted\'', [
      settlementId,
    ])
  ).n,
  1,
  'El trigger debe crear exactamente un pago.',
);
await expectError(
  'select pay_settlement($1, $2, $3)',
  [settlementId, usdAccount, 'PAY-2'],
  '22023',
  'aprobada|pago',
);
const firstPaymentId = (
  await one('select id from payments where settlement_id = $1 and status = \'posted\'', [settlementId])
).id;
await q('select void_payment($1, $2)', [firstPaymentId, 'Prueba de anulación']);
assert.equal((await one('select status from settlements where id = $1', [settlementId])).status, 'approved');
const secondPaymentEntry = (
  await q("select pay_settlement($1, $2, 'PAY-3') as id", [settlementId, usdAccount])
).rows[0].id;
assert.ok(secondPaymentEntry && secondPaymentEntry !== firstPaymentEntry, 'Debe permitirse repagar tras anular el pago.');
assert.equal(
  (
    await one('select count(*)::int as n from ledger_entries where reference_type = \'settlement\' and reference_id = $1', [
      settlementId,
    ])
  ).n,
  3,
  'El repago debe conservar el asiento original, su reverso y el nuevo pago.',
);
assert.equal(
  (
    await one(
      "select count(*)::int as n from ledger_entries e where e.reference_type = 'settlement' and e.reference_id = $1 and e.reverses_entry_id is null and not exists (select 1 from ledger_entries r where r.reverses_entry_id = e.id)",
      [settlementId],
    )
  ).n,
  1,
  'Debe existir un único pago activo.',
);
console.log('OK pay_settlement y repago');

// ---------------------------------------------------------------------------
// Anulación de venta: reverso real, reportes y resync.
// ---------------------------------------------------------------------------
const cancellationSale = (
  await q(
    "select register_sale($1, $2, 'approved', 10000, 'USD', 1000, 0, 'hotmart', 'CANCEL-1', 'CANCEL-TX', 'Comprador', 'cancel@audit.test', null, 1, '2026-01-20T12:00:00Z', 'pending', '{}') as id",
    [workspaceId, product],
  )
).rows[0].id;
const hotmartAccount = (
  await one("select id from financial_accounts where workspace_id = $1 and currency = 'USD' and kind = 'hotmart' limit 1", [
    workspaceId,
  ])
).id;
const balanceBeforeCancel = (await one('select balance_cents from account_balances where account_id = $1', [hotmartAccount])).balance_cents;
await q("select update_sale_status($1, 'canceled')", [cancellationSale]);
const balanceAfterCancel = (await one('select balance_cents from account_balances where account_id = $1', [hotmartAccount])).balance_cents;
assert.equal(
  Number(balanceAfterCancel),
  Number(balanceBeforeCancel) - 9000,
  'La cancelación debe revertir ingreso y comisión.',
);
assert.equal(
  (
    await one(
      "select count(*)::int as n from ledger_entries e where e.reference_type = 'sale' and e.reference_id = $1 and e.movement_type in ('sale_income','platform_fee','affiliate_fee') and e.reverses_entry_id is null and not exists (select 1 from ledger_entries r where r.reverses_entry_id = e.id)",
      [cancellationSale],
    )
  ).n,
  0,
  'No deben quedar asientos activos de la venta cancelada.',
);
const cancelDashboard = json(
  (await one("select dashboard_summary($1, '2026-01-01', '2026-01-31') as data", [workspaceId])).data,
);
assert.equal(Number(cancelDashboard.kpis.gross_cents), 100000, 'Solo debe contar la venta no cancelada.');
const canceledPreview = json((await q("select settlement_preview($1, '2026-01-01', '2026-01-31') as data", [partnership])).rows[0].data);
const canceledNet = Number(canceledPreview.net_sales_cents);
assert.equal(canceledNet, 90000, 'La liquidación no debe incluir la venta cancelada.');
assert.equal(Number(canceledPreview.operator_share_cents), 36000, 'El operador debe conservar su 40%.');
assert.equal(Number(canceledPreview.creator_share_cents), 54000, 'El creador debe conservar su 60%.');
await q(
  "select register_sale($1, $2, 'approved', 10000, 'USD', 1000, 0, 'hotmart', 'CANCEL-1', 'CANCEL-TX', 'Comprador', 'cancel@audit.test', null, 1, '2026-01-20T12:00:00Z', 'pending', '{}')",
  [workspaceId, product],
);
assert.equal((await one('select status from sales where id = $1', [cancellationSale])).status, 'canceled');

const hotmartCancelSale = (
  await q(
    "select register_sale($1, $2, 'approved', 6000, 'USD', 600, 0, 'hotmart', 'CANCEL-EVENT-1', 'CANCEL-EVENT-TX', 'Comprador', 'cancel2@audit.test', null, 1, '2026-01-22T12:00:00Z', 'pending', '{}') as id",
    [workspaceId, product],
  )
).rows[0].id;
const hotmartBalanceBefore = Number(
  (await one('select balance_cents from account_balances where account_id = $1', [hotmartAccount])).balance_cents,
);
await q(
  "select register_sale($1, $2, 'canceled', 6000, 'USD', 600, 0, 'hotmart', 'CANCEL-EVENT-1', 'CANCEL-EVENT-TX', 'Comprador', 'cancel2@audit.test', null, 1, '2026-01-22T12:00:00Z', 'pending', '{}')",
  [workspaceId, product],
);
const hotmartBalanceAfter = Number(
  (await one('select balance_cents from account_balances where account_id = $1', [hotmartAccount])).balance_cents,
);
assert.equal((await one('select status from sales where id = $1', [hotmartCancelSale])).status, 'canceled');
assert.equal(hotmartBalanceAfter, hotmartBalanceBefore - 5400, 'La cancelación Hotmart debe reversar el neto.');
await q(
  "select register_sale($1, $2, 'approved', 6000, 'USD', 600, 0, 'hotmart', 'CANCEL-EVENT-1', 'CANCEL-EVENT-TX', 'Comprador', 'cancel2@audit.test', null, 1, '2026-01-22T12:00:00Z', 'pending', '{}')",
  [workspaceId, product],
);
assert.equal((await one('select status from sales where id = $1', [hotmartCancelSale])).status, 'canceled');
console.log('OK anulación, cancelación Hotmart y resync');

// ---------------------------------------------------------------------------
// Eliminación segura: tombstone y resync sin resurrección.
// ---------------------------------------------------------------------------
const deletedSale = (
  await q(
    "select register_sale($1, $2, 'approved', 7000, 'USD', 0, 0, 'hotmart', 'DELETE-1', 'DELETE-TX', 'Comprador', 'delete@audit.test', null, 1, '2026-02-05T12:00:00Z', 'pending', '{}') as id",
    [workspaceId, product],
  )
).rows[0].id;
await q("select safe_delete($1, 'sale', $2, 'Venta creada por error')", [workspaceId, deletedSale]);
assert.ok((await one('select deleted_at from sales where id = $1', [deletedSale])).deleted_at);
await q(
  "select register_sale($1, $2, 'approved', 7000, 'USD', 0, 0, 'hotmart', 'DELETE-1', 'DELETE-TX', 'Comprador', 'delete@audit.test', null, 1, '2026-02-05T12:00:00Z', 'pending', '{}')",
  [workspaceId, product],
);
assert.equal((await one('select status from sales where id = $1', [deletedSale])).status, 'canceled');
assert.ok((await one('select deleted_at from sales where id = $1', [deletedSale])).deleted_at);
const febDashboard = json(
  (await one("select dashboard_summary($1, '2026-02-01', '2026-02-28') as data", [workspaceId])).data,
);
assert.equal(Number(febDashboard.kpis.gross_cents), 0, 'La venta eliminada no debe reaparecer en reportes.');
console.log('OK eliminación segura y tombstone');

// ---------------------------------------------------------------------------
// Reembolsos parciales por mes.
// ---------------------------------------------------------------------------
const refundSale = (
  await q(
    "select register_sale($1, $2, 'approved', 10000, 'USD', 1000, 0, 'manual', 'REFUND-1', 'REFUND-TX', 'Comprador', 'refund@audit.test', null, 1, '2026-01-10T12:00:00Z', 'pending', '{}') as id",
    [workspaceId, product],
  )
).rows[0].id;
await q("select register_sale_refund($1, 1000, 'Reembolso enero', null, '2026-01-20T12:00:00Z')", [refundSale]);
await q("select register_sale_refund($1, 2000, 'Reembolso febrero', null, '2026-02-20T12:00:00Z')", [refundSale]);
assert.equal(
  (
    await one(
      'select count(*)::int as n, sum(amount_cents)::bigint as total from sale_refund_events where sale_id = $1',
      [refundSale],
    )
  ).n,
  2,
  'Cada reembolso debe generar un evento individual.',
);
const jan = json((await one("select dashboard_summary($1, '2026-01-01', '2026-01-31') as data", [workspaceId])).data);
const feb = json((await one("select dashboard_summary($1, '2026-02-01', '2026-02-28') as data", [workspaceId])).data);
assert.equal(Number(jan.kpis.refunds_cents), 1000, 'Enero debe reflejar solo el reembolso de enero.');
assert.equal(Number(feb.kpis.refunds_cents), 2000, 'Febrero debe reflejar solo el reembolso de febrero.');
console.log('OK reembolsos por periodo');

// ---------------------------------------------------------------------------
// Idempotencia de la cola offline.
// ---------------------------------------------------------------------------
const expenseOperation = '66666666-6666-4666-8666-666666666666';
const movementOperation = '77777777-7777-4777-8777-777777777777';
const category = (
  await one("select id from expense_categories where workspace_id = $1 and kind = 'expense' limit 1", [workspaceId])
).id;
const expense1 = (
  await q(
    "select create_expense($1, 'Gasto offline', 5000, 'USD', 'expense', $2, null, null, $3, 'operator', true, now(), null, $4) as id",
    [workspaceId, usdAccount, category, expenseOperation],
  )
).rows[0].id;
const expense2 = (
  await q(
    "select create_expense($1, 'Gasto offline', 5000, 'USD', 'expense', $2, null, null, $3, 'operator', true, now(), null, $4) as id",
    [workspaceId, usdAccount, category, expenseOperation],
  )
).rows[0].id;
assert.equal(expense2, expense1, 'El reintento del gasto debe devolver la misma entidad.');
assert.equal(
  (await one("select count(*)::int as n from expenses where description = 'Gasto offline'", [])).n,
  1,
  'El reintento no debe duplicar el gasto.',
);
const movement1 = (
  await q(
    "select register_movement($1, $2, 'inflow', 'adjustment', 3000, 'Movimiento offline', null, now(), $3) as id",
    [workspaceId, usdAccount, movementOperation],
  )
).rows[0].id;
const movement2 = (
  await q(
    "select register_movement($1, $2, 'inflow', 'adjustment', 3000, 'Movimiento offline', null, now(), $3) as id",
    [workspaceId, usdAccount, movementOperation],
  )
).rows[0].id;
assert.equal(movement2, movement1, 'El reintento del movimiento debe devolver el mismo asiento.');
assert.equal(
  (await one("select count(*)::int as n from ledger_entries where description = 'Movimiento offline'", [])).n,
  1,
  'El reintento no debe duplicar el movimiento.',
);
console.log('OK idempotencia offline');

// ---------------------------------------------------------------------------
// Auditoría de cartera, obligaciones y pagos.
// ---------------------------------------------------------------------------
const portfolioId = (
  await q("select save_portfolio($1, 'Cartera Audit', 'USD', null, null) as id", [workspaceId])
).rows[0].id;
const assetId = (
  await q("select save_portfolio_asset($1, $2, 'NVDA', 'NVIDIA', 'NASDAQ', 'USD', 18000, null) as id", [
    workspaceId,
    portfolioId,
  ])
).rows[0].id;
await q(
  "select register_portfolio_transaction($1, $2, $3, 'buy', 1, 18000, 0, 0, 'USD', null, now(), null, null)",
  [workspaceId, portfolioId, assetId],
);
const payableId = (
  await q("select create_payable($1, 'supplier', 'Proveedor Audit', 'Servicio', 20000, 'USD', null, null, null) as id", [
    workspaceId,
  ])
).rows[0].id;
await q("select pay_payable($1, $2, 20000, 'AUDIT-PAY', now(), 'bank', null)", [payableId, usdAccount]);
for (const entity of ['portfolios', 'portfolio_assets', 'portfolio_transactions', 'payables', 'payments']) {
  const count = (await one('select count(*)::int as n from audit_log where entity_type = $1', [entity])).n;
  assert.ok(count > 0, `La tabla ${entity} debe registrar auditoría.`);
}
console.log('OK auditoría de cartera y pagos');

// ---------------------------------------------------------------------------
// RLS/roles con claims: viewer no escribe, operator sí, workspace aislado.
// ---------------------------------------------------------------------------
await q('set role authenticated');
await useUser(VIEWER);
const visibleWorkspaces = await q('select id from workspaces order by id');
assert.equal(visibleWorkspaces.rows.length, 1, 'Viewer solo debe ver su workspace.');
assert.equal(visibleWorkspaces.rows[0].id, workspaceId);
await expectError(
  "select create_expense($1, 'No permitido', 1000, 'USD', 'expense', null, null, null, null, 'operator', true, now(), null, null)",
  [workspaceId],
  '42501',
  'rol no permite',
);
await expectError("select safe_delete($1, 'product', $2, 'viewer')", [workspaceId, product], '42501', 'rol no permite');
await useUser(OPERATOR);
const operatorExpense = (
  await q(
    "select create_expense($1, 'Gasto operador', 1000, 'USD', 'expense', null, null, null, null, 'operator', true, now(), null, null) as id",
    [workspaceId],
  )
).rows[0].id;
assert.ok(operatorExpense, 'Operator debe poder registrar gastos.');
await useUser(OTHER_OWNER);
const otherVisible = await q('select id from workspaces order by id');
assert.equal(otherVisible.rows.length, 1, 'El otro owner solo debe ver su workspace.');
assert.equal(otherVisible.rows[0].id, workspaceB);
assert.equal(
  (await q('select id from sales where id = $1', [cancellationSale])).rows.length,
  0,
  'Las ventas de otro workspace no deben ser visibles.',
);
await expectError(
  "select dashboard_summary($1, '2026-01-01', '2026-01-31')",
  [workspaceId],
  '42501',
  'acceso',
);
await q('reset role');
await useUser(OWNER);
console.log('OK RLS y roles');

console.log('AUDIT FIXES OK');
