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
const dir = 'supabase/migrations';
for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) {
  await db.exec(fs.readFileSync(path.join(dir, file), 'utf8'));
}
const user = '11111111-1111-4111-8111-111111111111';
await db.query('select set_config($1,$2,false)', ['request.jwt.claim.sub', user]);
await db.query('insert into auth.users (id,email,raw_user_meta_data) values ($1,$2,$3)', [user, 'owner@example.com', JSON.stringify({ full_name: 'Owner Test' })]);
const ws = (await db.query('select id from workspaces limit 1')).rows[0].id;
console.log('workspace', ws);
const one = async (sql, params=[]) => (await db.query(sql, params)).rows[0];
// A rate is required because the default workspace base currency is COP.
await db.query("insert into fx_rates (workspace_id,base_currency,quote_currency,rate,source,effective_date) values ($1,'USD','COP',4000,'trm',current_date)",[ws]);
const creator = (await db.query("insert into creators (workspace_id,name,email,status) values ($1,'Creador Test','c@example.com','active') returning id", [ws])).rows[0].id;
const partner = (await db.query("insert into partnerships (workspace_id,creator_id,name,status,currency,operator_share_bps,creator_share_bps) values ($1,$2,'Asociación Test','active','USD',4000,6000) returning id", [ws, creator])).rows[0].id;
const product = (await db.query("insert into products (workspace_id,partnership_id,name,status,hotmart_product_id,price_cents,currency) values ($1,$2,'Curso Test','live','HM-1',10000,'USD') returning id", [ws, partner])).rows[0].id;
// sale with product should inherit creator and be classified
const sale = (await db.query("select register_sale($1,$2,'approved',10000,'USD',1000,0,'hotmart','EXT-1','TX-1','Buyer','b@example.com',null,1,now(),'pending','{}') as id", [ws, product])).rows[0].id;
const saleRow = await one('select product_id,partnership_id,creator_id,classification_status,net_cents from sales where id=$1',[sale]);
console.log('sale', saleRow);
const ledger = await one("select count(*)::int as n, sum(amount_cents)::bigint as total from ledger_entries where reference_type='sale' and reference_id=$1",[sale]);
console.log('sale ledger', ledger);
assert.equal(Number(ledger.n), 2, 'La venta aprobada debe crear ingreso y comisión');
// partial refund
await db.query('select register_sale_refund($1,$2,$3,null,now())',[sale,2500,'prueba parcial']);
const partial = await one('select status,refund_cents from sales where id=$1',[sale]);
console.log('partial refund', partial);
assert.equal(Number(partial.refund_cents), 2500);
assert.equal(partial.status, 'partially_refunded');
const refundLedger = await one("select count(*)::int n, sum(amount_cents)::bigint total from ledger_entries where reference_type='sale' and reference_id=$1 and movement_type='refund'",[sale]);
console.log('refund ledger', refundLedger);
assert.equal(Number(refundLedger.total), 2500);
const partialDashboard = await one('select dashboard_summary($1,current_date,current_date) as d',[ws]);
const dash = typeof partialDashboard.d === 'string' ? JSON.parse(partialDashboard.d) : partialDashboard.d;
console.log('dashboard partial', { refunds: dash.kpis.refunds_cents, net: dash.kpis.net_revenue_cents });
assert.equal(Number(dash.kpis.refunds_cents), 2500 * 4000, 'El dashboard debe restar solo el reembolso parcial');
await db.query('select record_partial_refund($1,$2)',[sale,4000]);
const reconciled = await one('select status,refund_cents from sales where id=$1',[sale]);
console.log('reconciled partial', reconciled);
assert.equal(Number(reconciled.refund_cents), 4000);
const reconciledLedger = await one("select sum(amount_cents)::bigint total from ledger_entries where reference_type='sale' and reference_id=$1 and movement_type='refund'",[sale]);
assert.equal(Number(reconciledLedger.total), 4000);
await db.query('select register_sale_refund($1,$2,$3,null,now())',[sale,6000,'prueba total']);
const full = await one('select status,refund_cents from sales where id=$1',[sale]);
console.log('full refund', full);
assert.equal(Number(full.refund_cents), 10000);
assert.equal(full.status, 'refunded');
// unknown hotmart product -> review
const sale2 = (await db.query("select register_sale($1,null,'approved',5000,'USD',0,0,'hotmart','EXT-2','TX-2','Buyer 2',null,null,null,now(),'pending','{}') as id", [ws])).rows[0].id;
console.log('unknown sale classification', (await one('select classification_status,review_reason from sales where id=$1',[sale2])));
// reassign
await db.query('select reassign_sale($1,$2)', [sale2, product]);
console.log('reassigned', await one('select product_id,partnership_id,creator_id,classification_status from sales where id=$1',[sale2]));
await db.query("select update_sale_status($1,'refunded')",[sale2]);
const sale2Refund = await one('select status,refund_cents from sales where id=$1',[sale2]);
console.log('status refund', sale2Refund);
assert.equal(sale2Refund.status, 'refunded');
assert.equal(Number(sale2Refund.refund_cents), 5000);
// portfolio
const portfolio = (await db.query("select save_portfolio($1,'Cartera Test','USD','Broker X',null) as id",[ws])).rows[0].id;
const asset = (await db.query("select save_portfolio_asset($1,$2,'NVDA','NVIDIA','NASDAQ','USD',18000,null) as id",[ws,portfolio])).rows[0].id;
await db.query("select register_portfolio_transaction($1,$2,$3,'buy',2,18000,0,0,'USD',null,now(),null,null)",[ws,portfolio,asset]);
const pos = await one('select quantity,average_cost_cents,invested_cents,market_value_cents,unrealized_cents from portfolio_positions where asset_id=$1',[asset]);
console.log('position', pos);
await db.query('select update_portfolio_price($1,$2,$3,now())',[asset,20000,'manual']);
console.log('position after price', await one('select quantity,market_value_cents,unrealized_cents from portfolio_positions where asset_id=$1',[asset]));
// payable + payment
const payable = (await db.query("select create_payable($1,'supplier','Proveedor','Servicio',100000,'COP',current_date,null,null) as id",[ws])).rows[0].id;
const accountCop = (await one("select id from financial_accounts where workspace_id=$1 and currency='COP' limit 1",[ws])).id;
const payment = (await db.query('select pay_payable($1,$2,60000,null,now(),$3,null) as id',[payable,accountCop,'bank'])).rows[0].id;
console.log('payable partial', await one('select status,paid_cents from payables where id=$1',[payable]));
const balance = await one('select balance_cents from account_balances where account_id=$1',[accountCop]);
console.log('account balance after payment', balance);
await db.query('select void_payment($1,$2)',[payment,'test reversal']);
console.log('payable after void', await one('select status,paid_cents from payables where id=$1',[payable]));
console.log('payment receipt', await one("select number,status from documents where entity_type='payment' and entity_id=$1",[payment]));
// hotmart connection encryption
const conn = (await db.query("select save_hotmart_connection($1,'Principal','client-123','secret-xyz','token-abc',null) as id",[ws])).rows[0].id;
const creds = await one('select * from get_hotmart_credentials($1)',[conn]);
console.log('hotmart creds', { client_id: creds.client_id, secret: creds.client_secret, token: creds.webhook_token });
console.log('hotmart list', await one('select * from list_hotmart_connections($1)',[ws]));
// documents numbering
const doc1 = await one("insert into documents (workspace_id,kind,counterparty_name,status,currency,total_cents) values ($1,'invoice','Cliente', 'issued','COP',10000) returning number",[ws]);
const doc2 = await one("insert into documents (workspace_id,kind,counterparty_name,status,currency,total_cents) values ($1,'invoice','Cliente 2','issued','COP',20000) returning number",[ws]);
console.log('doc numbers', doc1.number, doc2.number);
// safe delete product with sales -> archived
console.log('safe delete product', await one("select safe_delete($1,'product',$2,'test') as r",[ws,product]));
console.log('product status', await one('select status from products where id=$1',[product]));
// fx status
console.log('fx status', await one('select base_currency,quote_currency,rate,source,age_days from fx_rate_status where workspace_id=$1',[ws]));
console.log('FUNCTIONAL OK');
