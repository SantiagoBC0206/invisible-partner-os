import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { citext } from '@electric-sql/pglite/contrib/citext';

const db = new PGlite({ extensions: { pgcrypto, citext } });
await db.exec(`
  create role anon;
  create role authenticated;
  create role service_role;
  create schema auth;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb, created_at timestamptz default now());
  create table auth.mfa_factors (id uuid primary key default gen_random_uuid(), user_id uuid, status text default 'unverified', factor_type text default 'totp', created_at timestamptz default now());
  create or replace function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
  create or replace function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
`);

for (const file of fs.readdirSync('supabase/migrations')
  .filter((name) => name.endsWith('.sql') && name <= '0012_roadmap_v2.sql')
  .sort()) {
  await db.exec(fs.readFileSync(path.join('supabase/migrations', file), 'utf8'));
}

const user = '88888888-8888-4888-8888-888888888888';
await db.query('insert into auth.users (id, email) values ($1, $2)', [user, 'upgrade@test.local']);
const workspace = (await db.query('select workspace_id from workspace_members where user_id = $1', [user])).rows[0]
  .workspace_id;
await db.query("update workspaces set base_currency = 'USD' where id = $1", [workspace]);
const sale = (
  await db.query(
    "select register_sale($1, null, 'approved', 10000, 'USD', 1000, 0, 'hotmart', 'UPGRADE-CANCEL', 'UPGRADE-TX', null, null, null, 1, now(), 'pending', '{}') as id",
    [workspace],
  )
).rows[0].id;
await db.query("select update_sale_status($1, 'canceled')", [sale]);
const broken = (
  await db.query(
    `select count(*)::int as n from ledger_entries e
     where e.reference_type = 'sale' and e.reference_id = $1
       and e.movement_type in ('sale_income','platform_fee')
       and e.reverses_entry_id is null
       and not exists (select 1 from ledger_entries r where r.reverses_entry_id = e.id)`,
    [sale],
  )
).rows[0].n;
if (broken !== 2) throw new Error(`El escenario histórico no quedó roto como se esperaba (${broken}).`);

await db.exec(fs.readFileSync('supabase/install-2.0.2.sql', 'utf8'));
const result = await db.query(`
  select
    to_regclass('public.sale_refund_events') as refund_events,
    to_regclass('public.offline_operations') as offline_operations
`);
if (!result.rows[0].refund_events || !result.rows[0].offline_operations) {
  throw new Error('El parche 2.0.2 no creó las tablas esperadas.');
}
const repaired = (
  await db.query(
    `select count(*)::int as n from ledger_entries e
     where e.reference_type = 'sale' and e.reference_id = $1
       and e.movement_type in ('sale_income','platform_fee')
       and e.reverses_entry_id is null
       and not exists (select 1 from ledger_entries r where r.reverses_entry_id = e.id)`,
    [sale],
  )
).rows[0].n;
if (repaired !== 0) throw new Error('El parche no reparó los asientos históricos de la venta cancelada.');
console.log('UPGRADE 2.0.2 OK');
