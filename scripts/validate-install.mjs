import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { citext } from '@electric-sql/pglite/contrib/citext';
const db = new PGlite({ extensions: { pgcrypto, citext } });
await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}'::jsonb,created_at timestamptz default now());
create table auth.mfa_factors(id uuid primary key default gen_random_uuid(),user_id uuid,status text default 'unverified',factor_type text default 'totp',created_at timestamptz default now());
create or replace function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
create or replace function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;`);
for (const f of fs.readdirSync('supabase/migrations').filter(f=>f.endsWith('.sql') && f < '0011').sort()) {
  await db.exec(fs.readFileSync(path.join('supabase/migrations',f),'utf8'));
}
await db.exec(fs.readFileSync('supabase/install-2.0.sql','utf8'));
console.log('INSTALL 2.0 OK');

