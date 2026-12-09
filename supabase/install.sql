-- ============================================================================
-- INVISIBLE PARTNER OS - Unified SQL installer
-- Generated from supabase/migrations on 2026-12-08T00:44:50.199Z
-- Run once on a NEW project. Do not use on an existing database.
-- Each migration runs in its own transaction.
-- ============================================================================


begin;

-- >>> 0001_schema.sql
-- ============================================================================
-- INVISIBLE PARTNER OS — 0001 schema
-- Money is stored as integer minor units (cents) in bigint columns.
-- Percentages are stored as basis points (10000 = 100.00%).
-- ============================================================================

create extension if not exists "pgcrypto";
create extension if not exists "citext";

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type workspace_role as enum ('owner', 'admin', 'operator', 'viewer');
create type creator_status as enum ('active', 'paused', 'ended');
create type partnership_status as enum ('draft', 'active', 'paused', 'ended');
create type product_kind as enum ('course', 'ebook', 'mentorship', 'membership', 'other');
create type product_status as enum ('draft', 'live', 'paused', 'retired');
create type sale_source as enum ('hotmart', 'manual', 'other');
create type sale_status as enum ('pending', 'approved', 'refunded', 'chargeback', 'canceled');
create type classification_status as enum ('classified', 'review');
create type hotmart_funding_status as enum ('pending', 'settled', 'withdrawn', 'banked');
create type settlement_status as enum ('draft', 'approved', 'paid', 'void');
create type account_kind as enum ('bank', 'hotmart', 'cash', 'wallet', 'other');
create type movement_direction as enum ('inflow', 'outflow');
create type movement_type as enum (
  'sale_income', 'refund', 'platform_fee', 'affiliate_fee', 'expense', 'investment',
  'capital_contribution', 'capital_recovery', 'settlement_payment', 'transfer_in',
  'transfer_out', 'adjustment', 'opening'
);
create type expense_kind as enum ('expense', 'income', 'investment');
create type paid_by as enum ('operator', 'creator', 'shared');
create type fx_source as enum ('trm', 'bank', 'manual', 'hotmart');
create type sync_status as enum ('running', 'success', 'partial', 'failed');
create type document_kind as enum ('invoice', 'quote', 'receipt', 'settlement_receipt', 'contract', 'other');
create type document_status as enum ('draft', 'issued', 'paid', 'void');

-- ---------------------------------------------------------------------------
-- Identity & tenancy
-- ---------------------------------------------------------------------------
create table profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email citext not null,
  full_name text,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  legal_name text,
  tax_id text,
  base_currency char(3) not null default 'COP' check (base_currency ~ '^[A-Z]{3}$'),
  locale text not null default 'es-CO',
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table workspace_members (
  workspace_id uuid not null references workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role workspace_role not null default 'viewer',
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index workspace_members_user_idx on workspace_members (user_id);

create table app_settings (
  workspace_id uuid not null references workspaces (id) on delete cascade,
  key text not null,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id),
  primary key (workspace_id, key)
);

-- ---------------------------------------------------------------------------
-- Business core
-- ---------------------------------------------------------------------------
create table creators (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  email citext,
  phone text,
  country char(2),
  tax_id text,
  socials jsonb not null default '{}'::jsonb,
  status creator_status not null default 'active',
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index creators_workspace_idx on creators (workspace_id, status);

create table partnerships (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  creator_id uuid not null references creators (id) on delete restrict,
  name text not null check (length(trim(name)) > 0),
  status partnership_status not null default 'draft',
  start_date date not null default current_date,
  end_date date,
  currency char(3) not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  operator_share_bps integer not null default 4000 check (operator_share_bps between 0 and 10000),
  creator_share_bps integer not null default 6000 check (creator_share_bps between 0 and 10000),
  capital_operator_cents bigint not null default 0 check (capital_operator_cents >= 0),
  capital_creator_cents bigint not null default 0 check (capital_creator_cents >= 0),
  operator_capital_recovered_cents bigint not null default 0 check (operator_capital_recovered_cents >= 0),
  creator_capital_recovered_cents bigint not null default 0 check (creator_capital_recovered_cents >= 0),
  responsibilities jsonb not null default '{}'::jsonb,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint partnership_shares_sum check (operator_share_bps + creator_share_bps = 10000)
);
create index partnerships_workspace_idx on partnerships (workspace_id, status);
create index partnerships_creator_idx on partnerships (creator_id);

create table partnership_versions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  partnership_id uuid not null references partnerships (id) on delete cascade,
  version integer not null,
  effective_from date not null,
  operator_share_bps integer not null check (operator_share_bps between 0 and 10000),
  creator_share_bps integer not null check (creator_share_bps between 0 and 10000),
  deduct_expenses boolean not null default true,
  recover_capital boolean not null default true,
  distribution_priority jsonb not null default '["expenses","capital","profit"]'::jsonb,
  terms jsonb not null default '{}'::jsonb,
  notes text,
  is_current boolean not null default true,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  unique (partnership_id, version)
);
create unique index partnership_versions_one_current on partnership_versions (partnership_id) where is_current;
create index partnership_versions_lookup on partnership_versions (partnership_id, effective_from desc);

create table products (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  partnership_id uuid references partnerships (id) on delete set null,
  name text not null check (length(trim(name)) > 0),
  kind product_kind not null default 'course',
  status product_status not null default 'draft',
  hotmart_product_id text,
  price_cents bigint check (price_cents is null or price_cents >= 0),
  currency char(3) not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  operator_share_bps_override integer check (operator_share_bps_override between 0 and 10000),
  launch_date date,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index products_hotmart_id_unique on products (workspace_id, hotmart_product_id)
  where hotmart_product_id is not null;
create index products_workspace_idx on products (workspace_id, status);
create index products_partnership_idx on products (partnership_id);

-- ---------------------------------------------------------------------------
-- Sales
-- ---------------------------------------------------------------------------
create table sales (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  product_id uuid references products (id) on delete set null,
  partnership_id uuid references partnerships (id) on delete set null,
  creator_id uuid references creators (id) on delete set null,
  source sale_source not null default 'manual',
  external_id text,
  transaction_code text,
  status sale_status not null default 'pending',
  classification_status classification_status not null default 'classified',
  hotmart_funding_status hotmart_funding_status not null default 'pending',
  buyer_name text,
  buyer_email citext,
  gross_cents bigint not null default 0 check (gross_cents >= 0),
  currency char(3) not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  fee_cents bigint not null default 0 check (fee_cents >= 0),
  affiliate_cents bigint not null default 0 check (affiliate_cents >= 0),
  net_cents bigint generated always as (gross_cents - fee_cents - affiliate_cents) stored,
  coupon text,
  installments integer check (installments is null or installments > 0),
  sale_date timestamptz not null default now(),
  approved_at timestamptz,
  refunded_at timestamptz,
  settled_at timestamptz,
  withdrawn_at timestamptz,
  banked_at timestamptz,
  raw jsonb not null default '{}'::jsonb,
  review_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, source, external_id)
);
create index sales_workspace_date_idx on sales (workspace_id, sale_date desc);
create index sales_status_idx on sales (workspace_id, status);
create index sales_review_idx on sales (workspace_id) where classification_status = 'review';
create index sales_partnership_idx on sales (partnership_id, approved_at);
create index sales_product_idx on sales (product_id);

create table hotmart_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  event_id text not null,
  event_type text not null,
  transaction_code text,
  payload jsonb not null,
  status text not null default 'received',
  error text,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  unique (workspace_id, event_id)
);
create index hotmart_events_status_idx on hotmart_events (workspace_id, status, received_at desc);

create table sync_runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  source text not null default 'hotmart',
  status sync_status not null default 'running',
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  items_seen integer not null default 0,
  items_imported integer not null default 0,
  items_skipped integer not null default 0,
  items_failed integer not null default 0,
  error text,
  details jsonb not null default '{}'::jsonb
);
create index sync_runs_workspace_idx on sync_runs (workspace_id, started_at desc);

-- ---------------------------------------------------------------------------
-- Finance
-- ---------------------------------------------------------------------------
create table expense_categories (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  name text not null,
  kind expense_kind not null default 'expense',
  is_deductible boolean not null default true,
  color text,
  created_at timestamptz not null default now(),
  unique (workspace_id, name)
);

create table financial_accounts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  name text not null,
  kind account_kind not null default 'bank',
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  opening_balance_cents bigint not null default 0,
  institution text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index financial_accounts_workspace_idx on financial_accounts (workspace_id, is_active);

create table ledger_entries (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  account_id uuid not null references financial_accounts (id) on delete restrict,
  direction movement_direction not null,
  movement_type movement_type not null,
  amount_cents bigint not null check (amount_cents > 0),
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  fx_rate numeric(20, 10) not null default 1 check (fx_rate > 0),
  base_amount_cents bigint not null check (base_amount_cents > 0),
  base_currency char(3) not null check (base_currency ~ '^[A-Z]{3}$'),
  category_id uuid references expense_categories (id) on delete set null,
  description text not null,
  reference_type text,
  reference_id uuid,
  transfer_group_id uuid,
  reverses_entry_id uuid references ledger_entries (id),
  occurred_at timestamptz not null default now(),
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now()
);
create index ledger_account_idx on ledger_entries (account_id, occurred_at);
create index ledger_workspace_idx on ledger_entries (workspace_id, occurred_at desc);
create index ledger_reference_idx on ledger_entries (workspace_id, reference_type, reference_id);
create unique index ledger_sale_income_unique on ledger_entries (reference_id)
  where reference_type = 'sale' and movement_type = 'sale_income' and reverses_entry_id is null;
create unique index ledger_settlement_payment_unique on ledger_entries (reference_id)
  where reference_type = 'settlement' and movement_type = 'settlement_payment';

create table expenses (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  partnership_id uuid references partnerships (id) on delete set null,
  product_id uuid references products (id) on delete set null,
  category_id uuid references expense_categories (id) on delete set null,
  account_id uuid references financial_accounts (id) on delete set null,
  kind expense_kind not null default 'expense',
  description text not null,
  amount_cents bigint not null check (amount_cents > 0),
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  fx_rate numeric(20, 10) not null default 1 check (fx_rate > 0),
  paid_by paid_by not null default 'operator',
  deductible boolean not null default true,
  incurred_at timestamptz not null default now(),
  ledger_entry_id uuid references ledger_entries (id) on delete set null,
  receipt_path text,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now()
);
create index expenses_workspace_idx on expenses (workspace_id, incurred_at desc);
create index expenses_partnership_idx on expenses (partnership_id, incurred_at);

create table settlements (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  partnership_id uuid not null references partnerships (id) on delete restrict,
  version_id uuid references partnership_versions (id) on delete set null,
  period_start date not null,
  period_end date not null,
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  gross_sales_cents bigint not null default 0,
  refunds_cents bigint not null default 0,
  fees_cents bigint not null default 0,
  net_sales_cents bigint not null default 0,
  deductible_expenses_cents bigint not null default 0,
  capital_recovery_cents bigint not null default 0,
  operator_capital_recovery_cents bigint not null default 0,
  creator_capital_recovery_cents bigint not null default 0,
  distributable_cents bigint not null default 0,
  operator_share_cents bigint not null default 0,
  creator_share_cents bigint not null default 0,
  operator_expenses_paid_cents bigint not null default 0,
  creator_expenses_paid_cents bigint not null default 0,
  operator_total_cents bigint not null default 0,
  creator_total_cents bigint not null default 0,
  status settlement_status not null default 'draft',
  calculation jsonb not null default '{}'::jsonb,
  approved_by uuid references auth.users (id),
  approved_at timestamptz,
  paid_at timestamptz,
  paid_account_id uuid references financial_accounts (id) on delete set null,
  payment_reference text,
  notes text,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (period_end >= period_start)
);
create index settlements_workspace_idx on settlements (workspace_id, period_end desc);
create index settlements_partnership_idx on settlements (partnership_id, period_end desc);

create table settlement_lines (
  id uuid primary key default gen_random_uuid(),
  settlement_id uuid not null references settlements (id) on delete cascade,
  product_id uuid references products (id) on delete set null,
  product_name text not null,
  operator_share_bps integer not null,
  gross_cents bigint not null default 0,
  refunds_cents bigint not null default 0,
  fees_cents bigint not null default 0,
  net_cents bigint not null default 0,
  distributable_cents bigint not null default 0,
  operator_cents bigint not null default 0,
  creator_cents bigint not null default 0,
  created_at timestamptz not null default now()
);
create index settlement_lines_settlement_idx on settlement_lines (settlement_id);

create table fx_rates (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  base_currency char(3) not null check (base_currency ~ '^[A-Z]{3}$'),
  quote_currency char(3) not null check (quote_currency ~ '^[A-Z]{3}$'),
  rate numeric(20, 10) not null check (rate > 0),
  source fx_source not null default 'manual',
  effective_date date not null default current_date,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  unique (workspace_id, base_currency, quote_currency, source, effective_date)
);
create index fx_rates_lookup on fx_rates (workspace_id, base_currency, quote_currency, effective_date desc);

-- ---------------------------------------------------------------------------
-- Documents & audit
-- ---------------------------------------------------------------------------
create sequence document_number_seq;

create table documents (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  kind document_kind not null default 'invoice',
  number text unique,
  entity_type text,
  entity_id uuid,
  counterparty_name text,
  counterparty_tax_id text,
  issue_date date not null default current_date,
  due_date date,
  status document_status not null default 'draft',
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  subtotal_cents bigint not null default 0 check (subtotal_cents >= 0),
  tax_cents bigint not null default 0 check (tax_cents >= 0),
  total_cents bigint not null default 0 check (total_cents >= 0),
  notes text,
  line_items jsonb not null default '[]'::jsonb,
  storage_path text,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index documents_workspace_idx on documents (workspace_id, issue_date desc);

create table audit_log (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references workspaces (id) on delete cascade,
  actor_id uuid references auth.users (id),
  action text not null,
  entity_type text not null,
  entity_id text,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);
create index audit_log_workspace_idx on audit_log (workspace_id, created_at desc);

create table security_events (
  id bigint generated always as identity primary key,
  workspace_id uuid references workspaces (id) on delete cascade,
  actor_id uuid references auth.users (id),
  event text not null,
  severity text not null default 'info',
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Triggers: updated_at, audit, immutable ledger, sale linkage, document number
-- ---------------------------------------------------------------------------
create or replace function set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

create or replace function audit_row_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_ws uuid;
  v_entity text := tg_table_name;
  v_id text;
begin
  if tg_op = 'DELETE' then
    v_ws := old.workspace_id;
    v_id := old.id::text;
  else
    v_ws := new.workspace_id;
    v_id := new.id::text;
  end if;
  insert into audit_log (workspace_id, actor_id, action, entity_type, entity_id, before, after)
  values (
    v_ws,
    auth.uid(),
    lower(tg_op),
    v_entity,
    v_id,
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) else null end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) else null end
  );
  return case when tg_op = 'DELETE' then old else new end;
end $$;

create or replace function block_ledger_mutation() returns trigger
language plpgsql as $$
begin
  raise exception 'El libro financiero es inmutable: registra un reverso en lugar de editar o borrar movimientos.'
    using errcode = 'check_violation';
end $$;

create trigger ledger_immutable before update or delete on ledger_entries
for each row execute function block_ledger_mutation();

create or replace function set_document_number() returns trigger
language plpgsql as $$
begin
  if new.number is null then
    new.number := upper(left(new.kind::text, 3)) || '-' || to_char(now(), 'YYYY') || '-' ||
      lpad(nextval('document_number_seq')::text, 5, '0');
  end if;
  return new;
end $$;

create trigger documents_number before insert on documents
for each row execute function set_document_number();

create or replace function fill_sale_relations() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_product products;
begin
  if new.product_id is not null then
    select * into v_product from products where id = new.product_id;
    if found then
      new.partnership_id := coalesce(new.partnership_id, v_product.partnership_id);
      if v_product.partnership_id is not null then
        select creator_id into new.creator_id from partnerships where id = v_product.partnership_id;
      end if;
      new.currency := coalesce(nullif(new.currency, ''), v_product.currency);
    end if;
  end if;
  if new.partnership_id is null or new.product_id is null then
    new.classification_status := 'review';
    new.review_reason := coalesce(new.review_reason, 'Venta sin producto o asociación identificable');
  else
    new.classification_status := 'classified';
    new.review_reason := null;
  end if;
  if new.status = 'approved' and new.approved_at is null then
    new.approved_at := now();
  end if;
  return new;
end $$;

create trigger sales_fill_relations before insert or update on sales
for each row execute function fill_sale_relations();

create trigger t_workspaces_updated before update on workspaces for each row execute function set_updated_at();
create trigger t_creators_updated before update on creators for each row execute function set_updated_at();
create trigger t_partnerships_updated before update on partnerships for each row execute function set_updated_at();
create trigger t_products_updated before update on products for each row execute function set_updated_at();
create trigger t_sales_updated before update on sales for each row execute function set_updated_at();
create trigger t_accounts_updated before update on financial_accounts for each row execute function set_updated_at();
create trigger t_settlements_updated before update on settlements for each row execute function set_updated_at();
create trigger t_documents_updated before update on documents for each row execute function set_updated_at();

create trigger a_creators after insert or update or delete on creators for each row execute function audit_row_change();
create trigger a_partnerships after insert or update or delete on partnerships for each row execute function audit_row_change();
create trigger a_products after insert or update or delete on products for each row execute function audit_row_change();
create trigger a_sales after insert or update or delete on sales for each row execute function audit_row_change();
create trigger a_settlements after insert or update or delete on settlements for each row execute function audit_row_change();
create trigger a_documents after insert or update or delete on documents for each row execute function audit_row_change();
create trigger a_expenses after insert or update or delete on expenses for each row execute function audit_row_change();
create trigger a_ledger after insert on ledger_entries for each row execute function audit_row_change();

-- ---------------------------------------------------------------------------
-- Onboarding: profile + workspace + defaults for every new auth user
-- ---------------------------------------------------------------------------
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_workspace uuid;
  v_name text;
begin
  v_name := coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1));

  insert into profiles (id, email, full_name)
  values (new.id, new.email, v_name)
  on conflict (id) do nothing;

  if not exists (select 1 from workspace_members where user_id = new.id) then
    insert into workspaces (name, created_by)
    values ('Mi negocio', new.id)
    returning id into v_workspace;

    insert into workspace_members (workspace_id, user_id, role)
    values (v_workspace, new.id, 'owner');

    insert into financial_accounts (workspace_id, name, kind, currency)
    values
      (v_workspace, 'Cuenta principal COP', 'bank', 'COP'),
      (v_workspace, 'Saldo Hotmart USD', 'hotmart', 'USD');

    insert into expense_categories (workspace_id, name, kind, is_deductible, color) values
      (v_workspace, 'Publicidad', 'expense', true, '#f97316'),
      (v_workspace, 'Producción', 'expense', true, '#8b5cf6'),
      (v_workspace, 'Herramientas', 'expense', true, '#0ea5e9'),
      (v_workspace, 'Personal', 'expense', true, '#ec4899'),
      (v_workspace, 'Operación', 'expense', true, '#14b8a6'),
      (v_workspace, 'Administración', 'expense', true, '#64748b'),
      (v_workspace, 'Ingreso externo', 'income', false, '#22c55e'),
      (v_workspace, 'Inversión en producto', 'investment', true, '#eab308');
  end if;
  return new;
end $$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function handle_new_user();

commit;


begin;

-- >>> 0002_rls.sql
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

commit;


begin;

-- >>> 0003_financial_engine.sql
-- ============================================================================
-- 0003 Financial engine
-- All money math is server-side. Ledger rows are immutable; corrections are
-- reversals. Settlements are reproducible from their stored preview payload.
-- ============================================================================

create or replace function ws_base_currency(p_workspace uuid)
returns char(3) language sql stable security definer set search_path = public as $$
  select base_currency from workspaces where id = p_workspace;
$$;

create or replace function assert_member(p_workspace uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  if not is_workspace_member(p_workspace) then
    raise exception 'No tienes acceso a este espacio de trabajo.' using errcode = '42501';
  end if;
end $$;

create or replace function assert_operator(p_workspace uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  if not has_workspace_role(p_workspace, array['owner','admin','operator']::workspace_role[]) then
    raise exception 'Tu rol no permite modificar información financiera.' using errcode = '42501';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- FX
-- ---------------------------------------------------------------------------
create or replace function fx_rate_lookup(p_workspace uuid, p_from char(3), p_to char(3), p_date date)
returns numeric language plpgsql stable security definer set search_path = public as $$
declare
  v_rate numeric;
begin
  if p_from = p_to then return 1; end if;

  select rate into v_rate from fx_rates
  where workspace_id = p_workspace and base_currency = p_from and quote_currency = p_to
    and effective_date <= p_date
  order by effective_date desc, created_at desc limit 1;
  if v_rate is not null then return v_rate; end if;

  select 1 / rate into v_rate from fx_rates
  where workspace_id = p_workspace and base_currency = p_to and quote_currency = p_from
    and effective_date <= p_date
  order by effective_date desc, created_at desc limit 1;
  return v_rate;
end $$;

create or replace function convert_cents(
  p_workspace uuid, p_cents bigint, p_from char(3), p_to char(3), p_date date
) returns bigint language plpgsql stable security definer set search_path = public as $$
declare
  v_rate numeric;
  v_base char(3);
  v_r1 numeric;
  v_r2 numeric;
begin
  if p_cents is null then return 0; end if;
  if p_from = p_to then return p_cents; end if;

  v_rate := fx_rate_lookup(p_workspace, p_from, p_to, p_date);
  if v_rate is not null then return round(p_cents * v_rate)::bigint; end if;

  v_base := ws_base_currency(p_workspace);
  if p_from <> v_base and p_to <> v_base then
    v_r1 := fx_rate_lookup(p_workspace, p_from, v_base, p_date);
    v_r2 := fx_rate_lookup(p_workspace, v_base, p_to, p_date);
    if v_r1 is not null and v_r2 is not null then
      return round(p_cents * v_r1 * v_r2)::bigint;
    end if;
  end if;

  raise exception 'Falta la tasa de cambio % -> % para %. Cárgala en Divisas antes de continuar.',
    p_from, p_to, to_char(p_date, 'YYYY-MM-DD') using errcode = '22023';
end $$;

-- ---------------------------------------------------------------------------
-- Ledger primitives
-- ---------------------------------------------------------------------------
create or replace function post_ledger_entry(
  p_workspace uuid,
  p_account uuid,
  p_direction movement_direction,
  p_movement_type movement_type,
  p_amount_cents bigint,
  p_currency char(3),
  p_fx_rate numeric,
  p_description text,
  p_reference_type text default null,
  p_reference_id uuid default null,
  p_category_id uuid default null,
  p_transfer_group uuid default null,
  p_occurred_at timestamptz default now(),
  p_created_by uuid default null,
  p_reverses uuid default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_account financial_accounts;
  v_base char(3);
  v_rate numeric;
  v_id uuid;
begin
  perform assert_operator(p_workspace);
  if p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'El monto debe ser mayor que cero.' using errcode = '22023';
  end if;

  select * into v_account from financial_accounts where id = p_account and workspace_id = p_workspace;
  if not found then
    raise exception 'La cuenta no pertenece a este espacio de trabajo.' using errcode = '22023';
  end if;
  if v_account.currency <> p_currency then
    raise exception 'La moneda del movimiento (%) no coincide con la cuenta (%).', p_currency, v_account.currency
      using errcode = '22023';
  end if;

  v_base := ws_base_currency(p_workspace);
  v_rate := coalesce(p_fx_rate, fx_rate_lookup(p_workspace, p_currency, v_base, p_occurred_at::date));
  if v_rate is null then
    raise exception 'Falta la tasa de cambio % -> % para %. Cárgala en Divisas antes de continuar.',
      p_currency, v_base, to_char(p_occurred_at, 'YYYY-MM-DD') using errcode = '22023';
  end if;

  insert into ledger_entries (
    workspace_id, account_id, direction, movement_type, amount_cents, currency,
    fx_rate, base_amount_cents, base_currency, category_id, description,
    reference_type, reference_id, transfer_group_id, reverses_entry_id, occurred_at, created_by
  ) values (
    p_workspace, p_account, p_direction, p_movement_type, p_amount_cents, p_currency,
    v_rate, round(p_amount_cents * v_rate)::bigint, v_base, p_category_id, p_description,
    p_reference_type, p_reference_id, p_transfer_group, p_reverses, p_occurred_at,
    coalesce(p_created_by, auth.uid())
  ) returning id into v_id;

  return v_id;
end $$;

create or replace function reverse_ledger_entry(p_entry uuid, p_reason text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_entry ledger_entries;
  v_ws uuid;
begin
  select * into v_entry from ledger_entries where id = p_entry for update;
  if not found then raise exception 'Movimiento no encontrado.' using errcode = '22023'; end if;
  v_ws := v_entry.workspace_id;
  perform assert_operator(v_ws);

  if v_entry.reverses_entry_id is not null then
    raise exception 'No se puede reversar un reverso.' using errcode = '22023';
  end if;
  if exists (select 1 from ledger_entries where reverses_entry_id = p_entry) then
    raise exception 'Este movimiento ya fue reversado.' using errcode = '22023';
  end if;

  return post_ledger_entry(
    v_ws, v_entry.account_id,
    case when v_entry.direction = 'inflow' then 'outflow'::movement_direction else 'inflow'::movement_direction end,
    'adjustment', v_entry.amount_cents, v_entry.currency, v_entry.fx_rate,
    coalesce(p_reason, 'Reverso de: ' || v_entry.description),
    v_entry.reference_type, v_entry.reference_id, v_entry.category_id, v_entry.transfer_group_id,
    now(), auth.uid(), p_entry
  );
end $$;

create or replace function post_transfer(
  p_workspace uuid, p_from_account uuid, p_to_account uuid, p_amount_cents bigint,
  p_rate numeric default 1, p_occurred_at timestamptz default now(), p_description text default 'Transferencia'
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_from financial_accounts;
  v_to financial_accounts;
  v_group uuid := gen_random_uuid();
  v_target bigint;
begin
  perform assert_operator(p_workspace);
  select * into v_from from financial_accounts where id = p_from_account and workspace_id = p_workspace;
  select * into v_to from financial_accounts where id = p_to_account and workspace_id = p_workspace;
  if not found or v_from.id is null or v_to.id is null then
    raise exception 'Cuenta de origen o destino inválida.' using errcode = '22023';
  end if;
  if v_from.id = v_to.id then
    raise exception 'Las cuentas de origen y destino deben ser distintas.' using errcode = '22023';
  end if;
  v_target := round(p_amount_cents * coalesce(p_rate, 1))::bigint;

  perform post_ledger_entry(p_workspace, p_from_account, 'outflow', 'transfer_out', p_amount_cents,
    v_from.currency, 1, p_description, 'transfer', v_group, null, v_group, p_occurred_at);
  perform post_ledger_entry(p_workspace, p_to_account, 'inflow', 'transfer_in', v_target,
    v_to.currency, 1, p_description, 'transfer', v_group, null, v_group, p_occurred_at);
  return v_group;
end $$;

create or replace function ensure_account(p_workspace uuid, p_kind account_kind, p_currency char(3))
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_name text;
begin
  select id into v_id from financial_accounts
  where workspace_id = p_workspace and kind = p_kind and currency = p_currency and is_active
  order by created_at limit 1;
  if v_id is not null then return v_id; end if;

  v_name := case p_kind
    when 'hotmart' then 'Saldo Hotmart ' || p_currency
    when 'bank' then 'Cuenta bancaria ' || p_currency
    when 'cash' then 'Efectivo ' || p_currency
    else 'Cuenta ' || p_currency end;

  insert into financial_accounts (workspace_id, name, kind, currency)
  values (p_workspace, v_name, p_kind, p_currency)
  returning id into v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- Sales
-- ---------------------------------------------------------------------------
create or replace function post_sale_ledger(p_sale_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_sale sales;
  v_base char(3);
  v_rate numeric;
  v_account uuid;
begin
  select * into v_sale from sales where id = p_sale_id;
  if not found then return; end if;

  v_base := ws_base_currency(v_sale.workspace_id);
  v_rate := fx_rate_lookup(v_sale.workspace_id, v_sale.currency, v_base, v_sale.sale_date::date);
  if v_rate is null and v_sale.currency <> v_base then
    raise exception 'Falta la tasa % -> % para la venta del %.', v_sale.currency, v_base,
      to_char(v_sale.sale_date, 'YYYY-MM-DD') using errcode = '22023';
  end if;
  v_rate := coalesce(v_rate, 1);
  v_account := ensure_account(v_sale.workspace_id, 'hotmart', v_sale.currency);

  if v_sale.status = 'approved' then
    if not exists (
      select 1 from ledger_entries
      where reference_type = 'sale' and reference_id = v_sale.id and movement_type = 'sale_income'
    ) then
      perform post_ledger_entry(v_sale.workspace_id, v_account, 'inflow', 'sale_income', v_sale.gross_cents,
        v_sale.currency, v_rate, 'Venta ' || coalesce(v_sale.transaction_code, v_sale.external_id, 'manual'),
        'sale', v_sale.id, null, null, v_sale.sale_date);

      if v_sale.fee_cents > 0 then
        perform post_ledger_entry(v_sale.workspace_id, v_account, 'outflow', 'platform_fee', v_sale.fee_cents,
          v_sale.currency, v_rate, 'Comisión Hotmart ' || coalesce(v_sale.transaction_code, ''),
          'sale', v_sale.id, null, null, v_sale.sale_date);
      end if;
      if v_sale.affiliate_cents > 0 then
        perform post_ledger_entry(v_sale.workspace_id, v_account, 'outflow', 'affiliate_fee', v_sale.affiliate_cents,
          v_sale.currency, v_rate, 'Comisión de afiliado ' || coalesce(v_sale.transaction_code, ''),
          'sale', v_sale.id, null, null, v_sale.sale_date);
      end if;
    end if;
  end if;

  if v_sale.status in ('refunded', 'chargeback', 'canceled') then
    if not exists (
      select 1 from ledger_entries
      where reference_type = 'sale' and reference_id = v_sale.id
        and movement_type = 'refund' and direction = 'outflow'
    ) then
      perform post_ledger_entry(v_sale.workspace_id, v_account, 'outflow', 'refund', v_sale.gross_cents,
        v_sale.currency, v_rate, 'Reembolso ' || coalesce(v_sale.transaction_code, ''),
        'sale', v_sale.id, null, null, coalesce(v_sale.refunded_at, now()));
      if v_sale.fee_cents + v_sale.affiliate_cents > 0 then
        perform post_ledger_entry(v_sale.workspace_id, v_account, 'inflow', 'platform_fee',
          v_sale.fee_cents + v_sale.affiliate_cents, v_sale.currency, v_rate,
          'Devolución de comisiones ' || coalesce(v_sale.transaction_code, ''),
          'sale', v_sale.id, null, null, coalesce(v_sale.refunded_at, now()));
      end if;
    end if;
  end if;
end $$;

create or replace function register_sale(
  p_workspace uuid,
  p_product_id uuid,
  p_status sale_status,
  p_gross_cents bigint,
  p_currency char(3),
  p_fee_cents bigint default 0,
  p_affiliate_cents bigint default 0,
  p_source sale_source default 'manual',
  p_external_id text default null,
  p_transaction_code text default null,
  p_buyer_name text default null,
  p_buyer_email text default null,
  p_coupon text default null,
  p_installments integer default null,
  p_sale_date timestamptz default now(),
  p_funding_status hotmart_funding_status default 'pending',
  p_raw jsonb default '{}'::jsonb
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_product products;
begin
  perform assert_operator(p_workspace);
  if p_gross_cents is null or p_gross_cents < 0 then
    raise exception 'El valor bruto de la venta es inválido.' using errcode = '22023';
  end if;
  if p_fee_cents + p_affiliate_cents > p_gross_cents then
    raise exception 'Las comisiones no pueden superar el valor bruto.' using errcode = '22023';
  end if;

  if p_product_id is not null then
    select * into v_product from products where id = p_product_id and workspace_id = p_workspace;
    if not found then raise exception 'Producto no encontrado.' using errcode = '22023'; end if;
  end if;

  if p_external_id is not null then
    select id into v_id from sales
    where workspace_id = p_workspace and source = p_source and external_id = p_external_id;
  end if;

  if v_id is null then
    insert into sales (
      workspace_id, product_id, source, external_id, transaction_code, status,
      buyer_name, buyer_email, gross_cents, currency, fee_cents, affiliate_cents, coupon,
      installments, sale_date, refunded_at, hotmart_funding_status, raw, approved_at
    ) values (
      p_workspace, p_product_id, p_source, p_external_id, p_transaction_code, p_status,
      p_buyer_name, p_buyer_email, p_gross_cents, p_currency, p_fee_cents, p_affiliate_cents, p_coupon,
      p_installments, p_sale_date,
      case when p_status in ('refunded','chargeback') then now() else null end,
      p_funding_status, p_raw,
      case when p_status = 'approved' then p_sale_date else null end
    ) returning id into v_id;
  else
    update sales set
      status = p_status,
      fee_cents = p_fee_cents,
      affiliate_cents = p_affiliate_cents,
      gross_cents = p_gross_cents,
      hotmart_funding_status = p_funding_status,
      raw = p_raw,
      refunded_at = case when p_status in ('refunded','chargeback') and refunded_at is null then now() else refunded_at end,
      approved_at = case when p_status = 'approved' and approved_at is null then p_sale_date else approved_at end
    where id = v_id;
  end if;

  perform post_sale_ledger(v_id);
  return v_id;
end $$;

create or replace function update_sale_status(p_sale uuid, p_status sale_status)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_sale sales;
begin
  select * into v_sale from sales where id = p_sale for update;
  if not found then raise exception 'Venta no encontrada.' using errcode = '22023'; end if;
  perform assert_operator(v_sale.workspace_id);

  update sales set
    status = p_status,
    approved_at = case when p_status = 'approved' and approved_at is null then now() else approved_at end,
    refunded_at = case when p_status in ('refunded','chargeback') then now() else refunded_at end
  where id = p_sale;

  perform post_sale_ledger(p_sale);
end $$;

create or replace function import_sales(p_workspace uuid, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r jsonb;
  v_imported int := 0;
  v_skipped int := 0;
  v_failed int := 0;
  v_errors jsonb := '[]'::jsonb;
begin
  perform assert_operator(p_workspace);
  if jsonb_typeof(p_rows) <> 'array' then
    raise exception 'Se esperaba una lista de filas.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_rows) > 2000 then
    raise exception 'Máximo 2000 filas por importación.' using errcode = '22023';
  end if;

  for r in select * from jsonb_array_elements(p_rows) loop
    begin
      perform register_sale(
        p_workspace,
        nullif(r.line ->> 'product_id', '')::uuid,
        coalesce((r ->> 'status')::sale_status, 'approved'),
        (r ->> 'gross_cents')::bigint,
        coalesce((r ->> 'currency')::char(3), 'USD'),
        coalesce((r ->> 'fee_cents')::bigint, 0),
        coalesce((r ->> 'affiliate_cents')::bigint, 0),
        'manual',
        nullif(r ->> 'external_id', ''),
        nullif(r ->> 'transaction_code', ''),
        nullif(r ->> 'buyer_name', ''),
        nullif(r ->> 'buyer_email', ''),
        nullif(r ->> 'coupon', ''),
        nullif(r ->> 'installments', '')::int,
        coalesce((r ->> 'sale_date')::timestamptz, now())
      );
      v_imported := v_imported + 1;
    exception when others then
      v_failed := v_failed + 1;
      v_errors := v_errors || jsonb_build_array(jsonb_build_object('row', r, 'error', sqlerrm));
    end;
  end loop;

  return jsonb_build_object('imported', v_imported, 'failed', v_failed, 'skipped', v_skipped, 'errors', v_errors);
end $$;

-- ---------------------------------------------------------------------------
-- Expenses, income and investments
-- ---------------------------------------------------------------------------
create or replace function create_expense(
  p_workspace uuid,
  p_description text,
  p_amount_cents bigint,
  p_currency char(3),
  p_kind expense_kind default 'expense',
  p_account_id uuid default null,
  p_partnership_id uuid default null,
  p_product_id uuid default null,
  p_category_id uuid default null,
  p_paid_by paid_by default 'operator',
  p_deductible boolean default true,
  p_incurred_at timestamptz default now(),
  p_receipt_path text default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_account uuid;
  v_entry uuid;
  v_rate numeric;
  v_base char(3);
begin
  perform assert_operator(p_workspace);
  if p_amount_cents <= 0 then raise exception 'El monto debe ser mayor que cero.' using errcode = '22023'; end if;

  v_base := ws_base_currency(p_workspace);
  v_rate := fx_rate_lookup(p_workspace, p_currency, v_base, p_incurred_at::date);
  if v_rate is null and p_currency <> v_base then
    raise exception 'Falta la tasa % -> % para el gasto.', p_currency, v_base using errcode = '22023';
  end if;
  v_rate := coalesce(v_rate, 1);

  insert into expenses (
    workspace_id, partnership_id, product_id, category_id, account_id, kind, description,
    amount_cents, currency, fx_rate, paid_by, deductible, incurred_at, receipt_path, created_by
  ) values (
    p_workspace, p_partnership_id, p_product_id, p_category_id, p_account_id, p_kind, p_description,
    p_amount_cents, p_currency, v_rate, p_paid_by, p_deductible, p_incurred_at, p_receipt_path, auth.uid()
  ) returning id into v_id;

  if p_account_id is not null then
    v_entry := post_ledger_entry(
      p_workspace, p_account_id,
      case p_kind when 'income' then 'inflow'::movement_direction else 'outflow'::movement_direction end,
      case p_kind
        when 'investment' then 'investment'::movement_type
        when 'income' then 'adjustment'::movement_type
        else 'expense'::movement_type
      end,
      p_amount_cents, p_currency, v_rate, p_description, 'expense', v_id, p_category_id,
      null, p_incurred_at
    );
    update expenses set ledger_entry_id = v_entry where id = v_id;
  end if;

  return v_id;
end $$;

create or replace function register_movement(
  p_workspace uuid,
  p_account_id uuid,
  p_direction movement_direction,
  p_movement_type movement_type,
  p_amount_cents bigint,
  p_description text,
  p_category_id uuid default null,
  p_occurred_at timestamptz default now()
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_currency char(3);
begin
  perform assert_operator(p_workspace);
  select currency into v_currency from financial_accounts where id = p_account_id and workspace_id = p_workspace;
  if v_currency is null then raise exception 'Cuenta inválida.' using errcode = '22023'; end if;
  return post_ledger_entry(p_workspace, p_account_id, p_direction, p_movement_type, p_amount_cents,
    v_currency, null, p_description, null, null, p_category_id, null, p_occurred_at);
end $$;

-- ---------------------------------------------------------------------------
-- Settlements
-- ---------------------------------------------------------------------------
create or replace function settlement_preview(p_partnership uuid, p_from date, p_to date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_p partnerships;
  v_creator creators;
  v_version_id uuid;
  v_version_number integer;
  v_ver_operator_bps integer;
  v_ver_creator_bps integer;
  v_ver_recover boolean := true;
  v_currency char(3);
  v_base char(3);
  v_gross bigint := 0;
  v_refunds bigint := 0;
  v_fees bigint := 0;
  v_net bigint := 0;
  v_expenses bigint := 0;
  v_op_exp bigint := 0;
  v_cr_exp bigint := 0;
  v_cap_op_remaining bigint := 0;
  v_cap_cr_remaining bigint := 0;
  v_recovery bigint := 0;
  v_op_recovery bigint := 0;
  v_cr_recovery bigint := 0;
  v_pool bigint := 0;
  v_op_share bigint := 0;
  v_cr_share bigint := 0;
  v_lines jsonb := '[]'::jsonb;
  v_total_weight bigint := 0;
  v_allocated bigint := 0;
  v_max_weight bigint := 0;
  v_lines_out jsonb := '[]'::jsonb;
  r record;
  v_line_net bigint;
  v_line_pool bigint;
  v_line_op bigint;
  v_bps int;
  v_index int := 0;
  v_max_index int := 0;
  v_remainder bigint;
  v_warnings jsonb := '[]'::jsonb;
  v_sales_count int;
begin
  select * into v_p from partnerships where id = p_partnership;
  if not found then raise exception 'Asociación no encontrada.' using errcode = '22023'; end if;
  perform assert_member(v_p.workspace_id);
  select * into v_creator from creators where id = v_p.creator_id;
  v_currency := v_p.currency;
  v_base := ws_base_currency(v_p.workspace_id);

  select id, version, operator_share_bps, creator_share_bps, recover_capital
  into v_version_id, v_version_number, v_ver_operator_bps, v_ver_creator_bps, v_ver_recover
  from partnership_versions
  where partnership_id = p_partnership and is_current limit 1;
  if not found then
    v_ver_operator_bps := v_p.operator_share_bps;
    v_ver_creator_bps := v_p.creator_share_bps;
    v_ver_recover := true;
    v_warnings := v_warnings || jsonb_build_array('La asociación no tiene una versión de condiciones vigente.');
  end if;

  select count(*) into v_sales_count from sales
  where partnership_id = p_partnership
    and ((approved_at >= p_from and approved_at < (p_to + 1)) or (refunded_at >= p_from and refunded_at < (p_to + 1)));

  for r in
    select
      coalesce(s.product_id, '00000000-0000-0000-0000-000000000000'::uuid) as product_id,
      coalesce(pr.name, 'Sin producto') as product_name,
      coalesce(pr.operator_share_bps_override, v_ver_operator_bps, v_p.operator_share_bps) as operator_bps,
      coalesce(sum(case when s.approved_at >= p_from and s.approved_at < (p_to + 1)
        then convert_cents(v_p.workspace_id, s.gross_cents, s.currency, v_currency, s.approved_at::date) end), 0)::bigint as gross,
      coalesce(sum(case when s.refunded_at >= p_from and s.refunded_at < (p_to + 1)
        then convert_cents(v_p.workspace_id, s.gross_cents, s.currency, v_currency, s.refunded_at::date) end), 0)::bigint as refunds,
      coalesce(sum(case when s.approved_at >= p_from and s.approved_at < (p_to + 1)
        then convert_cents(v_p.workspace_id, s.fee_cents + s.affiliate_cents, s.currency, v_currency, s.approved_at::date) end), 0)::bigint as fees,
      coalesce(sum(case when s.refunded_at >= p_from and s.refunded_at < (p_to + 1)
        then convert_cents(v_p.workspace_id, s.fee_cents + s.affiliate_cents, s.currency, v_currency, s.refunded_at::date) end), 0)::bigint as refunded_fees
    from sales s
    left join products pr on pr.id = s.product_id
    where s.partnership_id = p_partnership
      and ((s.approved_at >= p_from and s.approved_at < (p_to + 1))
        or (s.refunded_at >= p_from and s.refunded_at < (p_to + 1)))
    group by 1, 2, 3
    order by 2
  loop
    v_line_net := r.gross - r.refunds - (r.fees - r.refunded_fees);
    v_gross := v_gross + r.gross;
    v_refunds := v_refunds + r.refunds;
    v_fees := v_fees + (r.fees - r.refunded_fees);
    v_net := v_net + v_line_net;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'product_id', r.product_id,
      'product_name', r.product_name,
      'operator_bps', r.operator_bps,
      'gross_cents', r.gross,
      'refunds_cents', r.refunds,
      'fees_cents', r.fees - r.refunded_fees,
      'net_cents', v_line_net
    ));
    if greatest(v_line_net, 0) > v_max_weight then v_max_weight := greatest(v_line_net, 0); end if;
    v_total_weight := v_total_weight + greatest(v_line_net, 0);
  end loop;

  -- Deductible expenses and who paid them
  for r in
    select e.amount_cents, e.currency, e.paid_by, e.incurred_at
    from expenses e
    where e.workspace_id = v_p.workspace_id and e.partnership_id = p_partnership
      and e.kind = 'expense' and e.deductible
      and e.incurred_at >= p_from and e.incurred_at < (p_to + 1)
  loop
    declare
      v_amt bigint := convert_cents(v_p.workspace_id, r.amount_cents, r.currency, v_currency, r.incurred_at::date);
    begin
      v_expenses := v_expenses + v_amt;
      if r.paid_by = 'operator' then v_op_exp := v_op_exp + v_amt;
      elsif r.paid_by = 'creator' then v_cr_exp := v_cr_exp + v_amt;
      else v_op_exp := v_op_exp + (v_amt / 2); v_cr_exp := v_cr_exp + (v_amt - (v_amt / 2)); end if;
    end;
  end loop;

  -- Outstanding capital, including recovery already paid through settlements
  v_cap_op_remaining := greatest(0,
    v_p.capital_operator_cents - v_p.operator_capital_recovered_cents -
    coalesce((select sum(operator_capital_recovery_cents) from settlements
      where partnership_id = p_partnership and status = 'paid'), 0));
  v_cap_cr_remaining := greatest(0,
    v_p.capital_creator_cents - v_p.creator_capital_recovered_cents -
    coalesce((select sum(creator_capital_recovery_cents) from settlements
      where partnership_id = p_partnership and status = 'paid'), 0));

  if coalesce(v_ver_recover, true) then
    v_recovery := least(v_cap_op_remaining + v_cap_cr_remaining, greatest(0, v_net - v_expenses));
    if v_cap_op_remaining + v_cap_cr_remaining > 0 then
      v_op_recovery := round(v_recovery::numeric * v_cap_op_remaining / (v_cap_op_remaining + v_cap_cr_remaining))::bigint;
      v_cr_recovery := v_recovery - v_op_recovery;
    end if;
  end if;

  v_pool := greatest(0, v_net - v_expenses - v_recovery);

  -- Allocate pool across products by positive net contribution (largest remainder)
  if jsonb_array_length(v_lines) = 0 then
    v_lines := jsonb_build_array(jsonb_build_object(
      'product_id', null, 'product_name', 'General', 'operator_bps', v_p.operator_share_bps,
      'gross_cents', 0, 'refunds_cents', 0, 'fees_cents', 0, 'net_cents', 0
    ));
  end if;
  if v_total_weight = 0 then
    v_lines_out := jsonb_build_array(jsonb_build_object(
      'product_id', null, 'product_name', 'General', 'operator_bps', v_p.operator_share_bps,
      'gross_cents', v_gross, 'refunds_cents', v_refunds, 'fees_cents', v_fees, 'net_cents', 0,
      'distributable_cents', 0, 'operator_cents', 0, 'creator_cents', 0
    ));
  else
    for r in select value as line from jsonb_array_elements(v_lines) loop
      v_index := v_index + 1;
      if greatest((r.line ->> 'net_cents')::bigint, 0) = v_max_weight then v_max_index := v_index; end if;
    end loop;

    v_index := 0;
    for r in select value as line from jsonb_array_elements(v_lines) loop
      v_index := v_index + 1;
      v_line_net := greatest((r.line ->> 'net_cents')::bigint, 0);
      if v_index = v_max_index then
        v_line_pool := v_pool - v_allocated;
      else
        v_line_pool := round(v_pool::numeric * v_line_net / v_total_weight)::bigint;
        v_allocated := v_allocated + v_line_pool;
      end if;
      v_bps := (r.line ->> 'operator_bps')::int;
      v_line_op := round(v_line_pool::numeric * v_bps / 10000)::bigint;
      v_op_share := v_op_share + v_line_op;
      v_lines_out := v_lines_out || jsonb_build_array(jsonb_build_object(
        'product_id', nullif(r.line ->> 'product_id', '00000000-0000-0000-0000-000000000000')::uuid,
        'product_name', r.line ->> 'product_name',
        'operator_bps', v_bps,
        'gross_cents', (r.line ->> 'gross_cents')::bigint,
        'refunds_cents', (r.line ->> 'refunds_cents')::bigint,
        'fees_cents', (r.line ->> 'fees_cents')::bigint,
        'net_cents', (r.line ->> 'net_cents')::bigint,
        'distributable_cents', v_line_pool,
        'operator_cents', v_line_op,
        'creator_cents', v_line_pool - v_line_op
      ));
    end loop;
  end if;

  v_cr_share := v_pool - v_op_share;

  if v_sales_count = 0 then
    v_warnings := v_warnings || jsonb_build_array('No hay ventas en el periodo seleccionado.');
  end if;
  if v_net < 0 then
    v_warnings := v_warnings || jsonb_build_array('El neto del periodo es negativo; la utilidad distribuible se fija en cero.');
  end if;

  return jsonb_build_object(
    'partnership_id', v_p.id,
    'partnership_name', v_p.name,
    'creator_name', v_creator.name,
    'currency', v_currency,
    'period_start', p_from,
    'period_end', p_to,
    'version_id', v_version_id,
    'version', v_version_number,
    'operator_share_bps', v_ver_operator_bps,
    'creator_share_bps', v_ver_creator_bps,
    'gross_sales_cents', v_gross,
    'refunds_cents', v_refunds,
    'fees_cents', v_fees,
    'net_sales_cents', v_net,
    'deductible_expenses_cents', v_expenses,
    'capital_recovery_cents', v_recovery,
    'operator_capital_recovery_cents', v_op_recovery,
    'creator_capital_recovery_cents', v_cr_recovery,
    'distributable_cents', v_pool,
    'operator_share_cents', v_op_share,
    'creator_share_cents', v_cr_share,
    'operator_expenses_paid_cents', v_op_exp,
    'creator_expenses_paid_cents', v_cr_exp,
    'operator_total_cents', v_op_share + v_op_exp,
    'creator_total_cents', v_cr_share + v_cr_exp,
    'sales_count', v_sales_count,
    'lines', v_lines_out,
    'warnings', v_warnings
  );
end $$;

create or replace function create_settlement(
  p_partnership uuid, p_from date, p_to date, p_notes text default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_preview jsonb;
  v_id uuid;
  v_ws uuid;
  v_line jsonb;
begin
  select workspace_id into v_ws from partnerships where id = p_partnership;
  if v_ws is null then raise exception 'Asociación no encontrada.' using errcode = '22023'; end if;
  perform assert_operator(v_ws);

  if exists (
    select 1 from settlements
    where partnership_id = p_partnership
      and status in ('draft', 'approved', 'paid')
      and period_start <= p_to and period_end >= p_from
  ) then
    raise exception 'Ya existe una liquidación vigente que se cruza con ese periodo.' using errcode = '22023';
  end if;

  v_preview := settlement_preview(p_partnership, p_from, p_to);

  insert into settlements (
    workspace_id, partnership_id, version_id, period_start, period_end, currency,
    gross_sales_cents, refunds_cents, fees_cents, net_sales_cents,
    deductible_expenses_cents, capital_recovery_cents,
    operator_capital_recovery_cents, creator_capital_recovery_cents,
    distributable_cents, operator_share_cents, creator_share_cents,
    operator_expenses_paid_cents, creator_expenses_paid_cents,
    operator_total_cents, creator_total_cents, status, calculation, notes, created_by
  ) values (
    v_ws, p_partnership, nullif(v_preview ->> 'version_id', '')::uuid, p_from, p_to,
    (v_preview ->> 'currency')::char(3),
    (v_preview ->> 'gross_sales_cents')::bigint,
    (v_preview ->> 'refunds_cents')::bigint,
    (v_preview ->> 'fees_cents')::bigint,
    (v_preview ->> 'net_sales_cents')::bigint,
    (v_preview ->> 'deductible_expenses_cents')::bigint,
    (v_preview ->> 'capital_recovery_cents')::bigint,
    (v_preview ->> 'operator_capital_recovery_cents')::bigint,
    (v_preview ->> 'creator_capital_recovery_cents')::bigint,
    (v_preview ->> 'distributable_cents')::bigint,
    (v_preview ->> 'operator_share_cents')::bigint,
    (v_preview ->> 'creator_share_cents')::bigint,
    (v_preview ->> 'operator_expenses_paid_cents')::bigint,
    (v_preview ->> 'creator_expenses_paid_cents')::bigint,
    (v_preview ->> 'operator_total_cents')::bigint,
    (v_preview ->> 'creator_total_cents')::bigint,
    'draft', v_preview, p_notes, auth.uid()
  ) returning id into v_id;

  for v_line in select * from jsonb_array_elements(v_preview -> 'lines') loop
    insert into settlement_lines (
      settlement_id, product_id, product_name, operator_share_bps,
      gross_cents, refunds_cents, fees_cents, net_cents,
      distributable_cents, operator_cents, creator_cents
    ) values (
      v_id,
      nullif(v_line ->> 'product_id', '')::uuid,
      v_line ->> 'product_name',
      (v_line ->> 'operator_bps')::int,
      (v_line ->> 'gross_cents')::bigint,
      (v_line ->> 'refunds_cents')::bigint,
      (v_line ->> 'fees_cents')::bigint,
      (v_line ->> 'net_cents')::bigint,
      (v_line ->> 'distributable_cents')::bigint,
      (v_line ->> 'operator_cents')::bigint,
      (v_line ->> 'creator_cents')::bigint
    );
  end loop;

  return v_id;
end $$;

create or replace function approve_settlement(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_s settlements;
begin
  select * into v_s from settlements where id = p_id for update;
  if not found then raise exception 'Liquidación no encontrada.' using errcode = '22023'; end if;
  perform assert_operator(v_s.workspace_id);
  if v_s.status <> 'draft' then
    raise exception 'Solo se puede aprobar una liquidación en borrador.' using errcode = '22023';
  end if;
  update settlements set status = 'approved', approved_by = auth.uid(), approved_at = now() where id = p_id;
end $$;

create or replace function pay_settlement(
  p_id uuid, p_account uuid, p_reference text, p_paid_at timestamptz default now()
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_s settlements;
  v_p partnerships;
  v_account financial_accounts;
  v_entry uuid;
  v_ws uuid;
begin
  select * into v_s from settlements where id = p_id for update;
  if not found then raise exception 'Liquidación no encontrada.' using errcode = '22023'; end if;
  v_ws := v_s.workspace_id;
  perform assert_operator(v_ws);
  if v_s.status <> 'approved' then
    raise exception 'La liquidación debe estar aprobada antes de registrar el pago.' using errcode = '22023';
  end if;
  if exists (select 1 from ledger_entries where reference_type = 'settlement' and reference_id = p_id
             and movement_type = 'settlement_payment') then
    raise exception 'Esta liquidación ya tiene un pago registrado.' using errcode = '22023';
  end if;

  select * into v_account from financial_accounts where id = p_account and workspace_id = v_ws;
  if not found then raise exception 'Cuenta de pago inválida.' using errcode = '22023'; end if;
  if v_account.currency <> v_s.currency then
    raise exception 'La cuenta de pago debe estar en %.', v_s.currency using errcode = '22023';
  end if;

  if v_s.creator_total_cents > 0 then
    v_entry := post_ledger_entry(
      v_ws, p_account, 'outflow', 'settlement_payment', v_s.creator_total_cents, v_s.currency,
      null, 'Pago liquidación ' || to_char(v_s.period_start, 'YYYY-MM-DD') || ' a ' || to_char(v_s.period_end, 'YYYY-MM-DD'),
      'settlement', v_s.id, null, null, p_paid_at
    );
  end if;

  update settlements set
    status = 'paid', paid_at = p_paid_at, paid_account_id = p_account, payment_reference = p_reference
  where id = p_id;

  select * into v_p from partnerships where id = v_s.partnership_id;
  insert into documents (
    workspace_id, kind, entity_type, entity_id, counterparty_name, issue_date, status,
    currency, subtotal_cents, tax_cents, total_cents, notes, line_items, created_by
  ) values (
    v_ws, 'settlement_receipt', 'settlement', v_s.id, (select name from creators where id = v_p.creator_id),
    p_paid_at::date, 'paid', v_s.currency, v_s.creator_total_cents, 0, v_s.creator_total_cents,
    'Comprobante de liquidación ' || v_p.name,
    jsonb_build_array(jsonb_build_object(
      'description', 'Participación del creador + reembolsos',
      'quantity', 1, 'unit_cents', v_s.creator_total_cents, 'total_cents', v_s.creator_total_cents
    )), auth.uid()
  );

  return v_entry;
end $$;

create or replace function void_settlement(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_s settlements;
begin
  select * into v_s from settlements where id = p_id for update;
  if not found then raise exception 'Liquidación no encontrada.' using errcode = '22023'; end if;
  perform assert_operator(v_s.workspace_id);
  if v_s.status = 'paid' then
    raise exception 'Una liquidación pagada no se anula: registra un ajuste o reliquidación.' using errcode = '22023';
  end if;
  update settlements set status = 'void', notes = coalesce(notes || E'\n', '') || 'Anulada: ' || p_reason where id = p_id;
end $$;

commit;


begin;

-- >>> 0004_reporting.sql
-- ============================================================================
-- 0004 Reporting, workspace creation and analytics
-- ============================================================================

create or replace function create_workspace(p_name text, p_base_currency char(3) default 'COP')
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'Sesión requerida.' using errcode = '42501'; end if;
  insert into workspaces (name, base_currency, created_by) values (p_name, p_base_currency, auth.uid()) returning id into v_id;
  insert into workspace_members (workspace_id, user_id, role) values (v_id, auth.uid(), 'owner');
  insert into financial_accounts (workspace_id, name, kind, currency)
  values (v_id, 'Cuenta principal ' || p_base_currency, 'bank', p_base_currency), (v_id, 'Saldo Hotmart USD', 'hotmart', 'USD');
  insert into expense_categories (workspace_id, name, kind, is_deductible, color) values
    (v_id, 'Publicidad', 'expense', true, '#f97316'),
    (v_id, 'Producción', 'expense', true, '#8b5cf6'),
    (v_id, 'Herramientas', 'expense', true, '#0ea5e9'),
    (v_id, 'Personal', 'expense', true, '#ec4899'),
    (v_id, 'Operación', 'expense', true, '#14b8a6'),
    (v_id, 'Administración', 'expense', true, '#64748b'),
    (v_id, 'Ingreso externo', 'income', false, '#22c55e'),
    (v_id, 'Inversión en producto', 'investment', true, '#eab308');
  return v_id;
end $$;

create or replace function dashboard_summary(p_workspace uuid, p_from date, p_to date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_base char(3);
  v_gross bigint := 0;
  v_refunds bigint := 0;
  v_fees bigint := 0;
  v_net bigint := 0;
  v_expenses bigint := 0;
  v_other_income bigint := 0;
  v_investments bigint := 0;
  v_ad_spend bigint := 0;
  v_sales_count int := 0;
  v_profit bigint := 0;
  v_cash bigint := 0;
  v_pending_settlements bigint := 0;
  v_cash_by_currency jsonb := '[]'::jsonb;
  v_monthly jsonb := '[]'::jsonb;
  v_top_products jsonb := '[]'::jsonb;
  v_partnerships jsonb := '[]'::jsonb;
  v_alerts jsonb := '[]'::jsonb;
  r record;
  v_month date;
  m_gross bigint;
  m_net bigint;
  m_exp bigint;
  v_rate numeric;
  v_review_count int;
  v_pending_count int;
  v_missing_rates text;
begin
  perform assert_member(p_workspace);
  v_base := ws_base_currency(p_workspace);

  for r in
    select s.gross_cents, s.fee_cents + s.affiliate_cents as fees, s.currency,
           s.approved_at, s.refunded_at
    from sales s
    where s.workspace_id = p_workspace and s.status <> 'canceled'
      and ((s.approved_at >= p_from and s.approved_at < (p_to + 1))
        or (s.refunded_at >= p_from and s.refunded_at < (p_to + 1)))
  loop
    if r.approved_at >= p_from and r.approved_at < (p_to + 1) then
      v_gross := v_gross + convert_cents(p_workspace, r.gross_cents, r.currency, v_base, r.approved_at::date);
      v_fees := v_fees + convert_cents(p_workspace, r.fees, r.currency, v_base, r.approved_at::date);
      v_sales_count := v_sales_count + 1;
    end if;
    if r.refunded_at >= p_from and r.refunded_at < (p_to + 1) then
      v_refunds := v_refunds + convert_cents(p_workspace, r.gross_cents, r.currency, v_base, r.refunded_at::date);
      v_fees := v_fees - convert_cents(p_workspace, r.fees, r.currency, v_base, r.refunded_at::date);
    end if;
  end loop;
  v_net := v_gross - v_refunds - v_fees;

  for r in
    select e.kind, e.amount_cents, e.currency, e.incurred_at, c.name as category_name
    from expenses e left join expense_categories c on c.id = e.category_id
    where e.workspace_id = p_workspace and e.incurred_at >= p_from and e.incurred_at < (p_to + 1)
  loop
    declare
      v_amt bigint := convert_cents(p_workspace, r.amount_cents, r.currency, v_base, r.incurred_at::date);
    begin
      if r.kind = 'expense' then
        v_expenses := v_expenses + v_amt;
        if r.category_name ilike 'publicidad%' then v_ad_spend := v_ad_spend + v_amt; end if;
      elsif r.kind = 'investment' then
        v_investments := v_investments + v_amt;
      end if;
    end;
  end loop;

  for r in
    select e.amount_cents, e.currency, e.occurred_at
    from ledger_entries e
    join expense_categories c on c.id = e.category_id
    where e.workspace_id = p_workspace and e.direction = 'inflow' and c.kind = 'income'
      and e.occurred_at >= p_from and e.occurred_at < (p_to + 1)
  loop
    v_other_income := v_other_income + convert_cents(p_workspace, r.amount_cents, r.currency, v_base, r.occurred_at::date);
  end loop;

  v_profit := v_net + v_other_income - v_expenses;

  for r in
    select a.currency, b.balance_cents as balance
    from financial_accounts a
    join account_balances b on b.account_id = a.id
    where a.workspace_id = p_workspace and a.is_active
  loop
    v_rate := fx_rate_lookup(p_workspace, r.currency, v_base, current_date);
    if v_rate is null and r.currency <> v_base then
      continue;
    end if;
    v_cash := v_cash + round(coalesce(r.balance, 0) * coalesce(v_rate, 1))::bigint;
    v_cash_by_currency := v_cash_by_currency || jsonb_build_array(jsonb_build_object(
      'currency', r.currency, 'balance_cents', coalesce(r.balance, 0), 'rate', coalesce(v_rate, 1)
    ));
  end loop;

  for r in
    select s.currency, sum(s.creator_total_cents) as amount
    from settlements s where s.workspace_id = p_workspace and s.status = 'approved'
    group by s.currency
  loop
    v_pending_settlements := v_pending_settlements +
      convert_cents(p_workspace, r.amount, r.currency, v_base, current_date);
  end loop;

  for v_month in
    select generate_series(date_trunc('month', p_from)::date, date_trunc('month', p_to)::date, interval '1 month')::date
  loop
    m_gross := 0; m_net := 0; m_exp := 0;
    for r in
      select s.gross_cents, s.fee_cents + s.affiliate_cents as fees, s.currency, s.approved_at
      from sales s where s.workspace_id = p_workspace
        and s.approved_at >= v_month and s.approved_at < (v_month + interval '1 month')
    loop
      m_gross := m_gross + convert_cents(p_workspace, r.gross_cents, r.currency, v_base, r.approved_at::date);
      m_net := m_net + convert_cents(p_workspace, r.gross_cents - r.fees, r.currency, v_base, r.approved_at::date);
    end loop;
    for r in
      select s.gross_cents, s.fee_cents + s.affiliate_cents as fees, s.currency, s.refunded_at
      from sales s where s.workspace_id = p_workspace
        and s.refunded_at >= v_month and s.refunded_at < (v_month + interval '1 month')
    loop
      m_net := m_net - convert_cents(p_workspace, r.gross_cents - r.fees, r.currency, v_base, r.refunded_at::date);
    end loop;
    for r in
      select e.amount_cents, e.currency, e.incurred_at from expenses e
      where e.workspace_id = p_workspace and e.kind = 'expense'
        and e.incurred_at >= v_month and e.incurred_at < (v_month + interval '1 month')
    loop
      m_exp := m_exp + convert_cents(p_workspace, r.amount_cents, r.currency, v_base, r.incurred_at::date);
    end loop;
    for r in
      select e.amount_cents, e.currency, e.occurred_at
      from ledger_entries e join expense_categories c on c.id = e.category_id
      where e.workspace_id = p_workspace and e.direction = 'inflow' and c.kind = 'income'
        and e.occurred_at >= v_month and e.occurred_at < (v_month + interval '1 month')
    loop
      m_net := m_net + convert_cents(p_workspace, r.amount_cents, r.currency, v_base, r.occurred_at::date);
    end loop;
    v_monthly := v_monthly || jsonb_build_array(jsonb_build_object(
      'month', to_char(v_month, 'YYYY-MM'), 'gross_cents', m_gross,
      'net_cents', m_net, 'expenses_cents', m_exp, 'profit_cents', m_net - m_exp
    ));
  end loop;

  select coalesce(jsonb_agg(t), '[]'::jsonb) into v_top_products from (
    select p.id, p.name,
      sum(convert_cents(p_workspace, s.net_cents, s.currency, v_base, s.approved_at::date))::bigint as net_cents,
      count(*)::int as sales_count
    from sales s join products p on p.id = s.product_id
    where s.workspace_id = p_workspace and s.status = 'approved'
      and s.approved_at >= p_from and s.approved_at < (p_to + 1)
    group by p.id, p.name
    order by sum(convert_cents(p_workspace, s.net_cents, s.currency, v_base, s.approved_at::date)) desc
    limit 5
  ) t;

  select coalesce(jsonb_agg(t), '[]'::jsonb) into v_partnerships from (
    select pa.id, pa.name, c.name as creator_name, pa.currency,
      coalesce(sum(case when s.status = 'approved'
        then convert_cents(p_workspace, s.net_cents, s.currency, pa.currency, s.approved_at::date)
        else 0 end), 0)::bigint as net_cents,
      count(s.id)::int as sales_count,
      pa.operator_share_bps, pa.creator_share_bps
    from partnerships pa
    join creators c on c.id = pa.creator_id
    left join sales s on s.partnership_id = pa.id and s.approved_at >= p_from and s.approved_at < (p_to + 1)
    where pa.workspace_id = p_workspace
    group by pa.id, pa.name, c.name, pa.currency, pa.operator_share_bps, pa.creator_share_bps
    order by coalesce(sum(case when s.status = 'approved'
      then convert_cents(p_workspace, s.net_cents, s.currency, pa.currency, s.approved_at::date)
      else 0 end), 0) desc
  ) t;

  select count(*) into v_review_count from sales where workspace_id = p_workspace and classification_status = 'review';
  select count(*) into v_pending_count from settlements where workspace_id = p_workspace and status = 'approved';

  select string_agg(distinct cur, ', ') into v_missing_rates from (
    select distinct currency as cur from sales where workspace_id = p_workspace
    union select distinct currency from expenses where workspace_id = p_workspace
    union select distinct currency from financial_accounts where workspace_id = p_workspace
  ) x where cur <> v_base and fx_rate_lookup(p_workspace, cur, v_base, current_date) is null;

  if v_review_count > 0 then
    v_alerts := v_alerts || jsonb_build_array(jsonb_build_object(
      'level', 'warning', 'title', v_review_count || ' venta(s) sin clasificar',
      'detail', 'Asigna producto y asociación en la bandeja de revisión.', 'link', '/ventas?review=1'));
  end if;
  if v_pending_count > 0 then
    v_alerts := v_alerts || jsonb_build_array(jsonb_build_object(
      'level', 'info', 'title', v_pending_count || ' liquidación(es) aprobadas sin pagar',
      'detail', 'Registra el pago para cerrar el periodo.', 'link', '/liquidaciones'));
  end if;
  if v_missing_rates is not null then
    v_alerts := v_alerts || jsonb_build_array(jsonb_build_object(
      'level', 'error', 'title', 'Faltan tasas de cambio',
      'detail', 'Monedas sin tasa: ' || v_missing_rates || '.', 'link', '/divisas'));
  end if;
  if v_profit < 0 then
    v_alerts := v_alerts || jsonb_build_array(jsonb_build_object(
      'level', 'error', 'title', 'El periodo cierra en pérdida',
      'detail', 'Los gastos superan el ingreso neto del periodo.', 'link', '/finanzas'));
  end if;

  return jsonb_build_object(
    'period', jsonb_build_object('from', p_from, 'to', p_to),
    'base_currency', v_base,
    'kpis', jsonb_build_object(
      'gross_cents', v_gross,
      'refunds_cents', v_refunds,
      'fees_cents', v_fees,
      'net_revenue_cents', v_net,
      'other_income_cents', v_other_income,
      'expenses_cents', v_expenses,
      'investments_cents', v_investments,
      'ad_spend_cents', v_ad_spend,
      'profit_cents', v_profit,
      'margin_bps', case when (v_net + v_other_income) > 0 then round(v_profit::numeric * 10000 / (v_net + v_other_income))::int else 0 end,
      'roi_bps', case when v_investments > 0 then round(v_profit::numeric * 10000 / v_investments)::int else 0 end,
      'roas_bps', case when v_ad_spend > 0 then round(v_net::numeric * 10000 / v_ad_spend)::int else 0 end,
      'sales_count', v_sales_count,
      'avg_ticket_cents', case when v_sales_count > 0 then v_gross / v_sales_count else 0 end,
      'refund_rate_bps', case when v_gross > 0 then round(v_refunds::numeric * 10000 / v_gross)::int else 0 end,
      'cash_available_cents', v_cash,
      'pending_settlements_cents', v_pending_settlements
    ),
    'monthly', v_monthly,
    'top_products', v_top_products,
    'partnerships', v_partnerships,
    'cash_by_currency', v_cash_by_currency,
    'alerts', v_alerts
  );
end $$;

revoke all on function create_workspace(text, char(3)) from public;
revoke all on function dashboard_summary(uuid, date, date) from public;
revoke all on function settlement_preview(uuid, date, date) from public;
revoke all on function create_settlement(uuid, date, date, text) from public;
revoke all on function approve_settlement(uuid) from public;
revoke all on function pay_settlement(uuid, uuid, text, timestamptz) from public;
revoke all on function void_settlement(uuid, text) from public;
revoke all on function register_sale(uuid, uuid, sale_status, bigint, character(3), bigint, bigint, sale_source, text, text, text, text, text, integer, timestamptz, hotmart_funding_status, jsonb) from public;
revoke all on function update_sale_status(uuid, sale_status) from public;
revoke all on function import_sales(uuid, jsonb) from public;
revoke all on function create_expense(uuid, text, bigint, character(3), expense_kind, uuid, uuid, uuid, uuid, paid_by, boolean, timestamptz, text) from public;
revoke all on function register_movement(uuid, uuid, movement_direction, movement_type, bigint, text, uuid, timestamptz) from public;
revoke all on function post_transfer(uuid, uuid, uuid, bigint, numeric, timestamptz, text) from public;
revoke all on function reverse_ledger_entry(uuid, text) from public;
revoke all on function post_ledger_entry(uuid, uuid, movement_direction, movement_type, bigint, character(3), numeric, text, text, uuid, uuid, uuid, timestamptz, uuid, uuid) from public;

grant execute on function create_workspace(text, char(3)) to authenticated;
grant execute on function dashboard_summary(uuid, date, date) to authenticated;
grant execute on function settlement_preview(uuid, date, date) to authenticated;
grant execute on function create_settlement(uuid, date, date, text) to authenticated;
grant execute on function approve_settlement(uuid) to authenticated;
grant execute on function pay_settlement(uuid, uuid, text, timestamptz) to authenticated;
grant execute on function void_settlement(uuid, text) to authenticated;
grant execute on function register_sale(uuid, uuid, sale_status, bigint, character(3), bigint, bigint, sale_source, text, text, text, text, text, integer, timestamptz, hotmart_funding_status, jsonb) to authenticated;
grant execute on function update_sale_status(uuid, sale_status) to authenticated;
grant execute on function import_sales(uuid, jsonb) to authenticated;
grant execute on function create_expense(uuid, text, bigint, character(3), expense_kind, uuid, uuid, uuid, uuid, paid_by, boolean, timestamptz, text) to authenticated;
grant execute on function register_movement(uuid, uuid, movement_direction, movement_type, bigint, text, uuid, timestamptz) to authenticated;
grant execute on function post_transfer(uuid, uuid, uuid, bigint, numeric, timestamptz, text) to authenticated;
grant execute on function reverse_ledger_entry(uuid, text) to authenticated;

commit;


begin;

-- >>> 0005_collaboration.sql
-- ============================================================================
-- 0005 Partnership versioning and sale classification
-- ============================================================================

create or replace function protect_partnership_shares() returns trigger
language plpgsql as $$
begin
  if (new.operator_share_bps <> old.operator_share_bps or new.creator_share_bps <> old.creator_share_bps)
     and coalesce(current_setting('app.allow_share_change', true), 'off') <> 'on' then
    raise exception 'Los porcentajes se cambian creando una nueva versión de condiciones.'
      using errcode = 'check_violation';
  end if;
  return new;
end $$;

drop trigger if exists partnerships_protect_shares on partnerships;
create trigger partnerships_protect_shares before update on partnerships
for each row execute function protect_partnership_shares();

create or replace function add_partnership_version(
  p_partnership uuid,
  p_effective_from date,
  p_operator_bps integer,
  p_creator_bps integer,
  p_deduct_expenses boolean default true,
  p_recover_capital boolean default true,
  p_terms jsonb default '{}'::jsonb,
  p_notes text default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_p partnerships;
  v_next int;
  v_id uuid;
begin
  select * into v_p from partnerships where id = p_partnership for update;
  if not found then raise exception 'Asociación no encontrada.' using errcode = '22023'; end if;
  perform assert_operator(v_p.workspace_id);

  if p_operator_bps < 0 or p_creator_bps < 0 or p_operator_bps + p_creator_bps <> 10000 then
    raise exception 'Los porcentajes deben sumar 100%%.' using errcode = '22023';
  end if;

  update partnership_versions set is_current = false
  where partnership_id = p_partnership and is_current;

  select coalesce(max(version), 0) + 1 into v_next from partnership_versions where partnership_id = p_partnership;

  insert into partnership_versions (
    workspace_id, partnership_id, version, effective_from, operator_share_bps, creator_share_bps,
    deduct_expenses, recover_capital, terms, notes, is_current, created_by
  ) values (
    v_p.workspace_id, p_partnership, v_next, p_effective_from, p_operator_bps, p_creator_bps,
    p_deduct_expenses, p_recover_capital, p_terms, p_notes, true, auth.uid()
  ) returning id into v_id;

  perform set_config('app.allow_share_change', 'on', true);
  update partnerships set operator_share_bps = p_operator_bps, creator_share_bps = p_creator_bps
  where id = p_partnership;
  perform set_config('app.allow_share_change', 'off', true);

  return v_id;
end $$;

create or replace function reassign_sale(p_sale uuid, p_product uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_sale sales;
  v_product products;
begin
  select * into v_sale from sales where id = p_sale for update;
  if not found then raise exception 'Venta no encontrada.' using errcode = '22023'; end if;
  perform assert_operator(v_sale.workspace_id);

  select * into v_product from products where id = p_product and workspace_id = v_sale.workspace_id;
  if not found then raise exception 'Producto no encontrado.' using errcode = '22023'; end if;

  update sales set product_id = p_product where id = p_sale;
end $$;

revoke all on function add_partnership_version(uuid, date, integer, integer, boolean, boolean, jsonb, text) from public;
revoke all on function reassign_sale(uuid, uuid) from public;
grant execute on function add_partnership_version(uuid, date, integer, integer, boolean, boolean, jsonb, text) to authenticated;
grant execute on function reassign_sale(uuid, uuid) to authenticated;

commit;


begin;

-- >>> 0006_grants.sql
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

commit;


begin;

-- >>> 0007_demo.sql
-- ============================================================================
-- 0007 Demo data
-- Creates a realistic dataset in an empty workspace so the operator can
-- validate dashboard, sales, finance and settlements immediately after deploy.
-- ============================================================================

create or replace function seed_demo_data(p_workspace uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cur char(3);
  v_bank uuid;
  v_cat_ads uuid;
  v_cat_tools uuid;
  v_cat_prod uuid;
  v_c1 uuid;
  v_c2 uuid;
  v_pa1 uuid;
  v_pa2 uuid;
  v_pr1 uuid;
  v_pr2 uuid;
  v_pr3 uuid;
  v_pr4 uuid;
  v_sale uuid;
  v_product uuid;
  v_amount bigint;
  v_days int;
  v_i int;
  v_refunds int := 0;
  v_settlement uuid;
  v_last_month_start date;
  v_last_month_end date;
  v_names text[] := array['Camila Rojas','Jorge Méndez','Laura Díaz','Santiago Ruiz','Valentina Cruz','Daniel Torres'];
begin
  perform assert_operator(p_workspace);

  if exists (select 1 from creators where workspace_id = p_workspace) then
    raise exception 'Este espacio ya tiene datos. La demostración solo se carga en un espacio vacío.'
      using errcode = '22023';
  end if;

  v_cur := ws_base_currency(p_workspace);

  select id into v_bank from financial_accounts
  where workspace_id = p_workspace and kind = 'bank' and currency = v_cur
  order by created_at limit 1;
  if v_bank is null then
    insert into financial_accounts (workspace_id, name, kind, currency, opening_balance_cents)
    values (p_workspace, 'Cuenta principal ' || v_cur, 'bank', v_cur, 0)
    returning id into v_bank;
  end if;

  select id into v_cat_ads from expense_categories where workspace_id = p_workspace and name = 'Publicidad' limit 1;
  select id into v_cat_tools from expense_categories where workspace_id = p_workspace and name = 'Herramientas' limit 1;
  select id into v_cat_prod from expense_categories where workspace_id = p_workspace and name = 'Producción' limit 1;

  insert into creators (workspace_id, name, email, phone, country, socials, status, notes)
  values
    (p_workspace, 'María Restrepo', 'maria@demo.local', '+57 300 111 2233', 'CO',
     '{"instagram":"@mariacreadora","youtube":"@mariaeduca"}'::jsonb, 'active',
     'Creadora de contenido educativo. Socia del operador en la academia.'),
    (p_workspace, 'Andrés Gómez', 'andres@demo.local', '+57 310 444 5566', 'CO',
     '{"instagram":"@andresmentor","tiktok":"@andresmentor"}'::jsonb, 'active',
     'Mentor de productividad y membresías.');

  select id into v_c1 from creators where workspace_id = p_workspace and name = 'María Restrepo';
  select id into v_c2 from creators where workspace_id = p_workspace and name = 'Andrés Gómez';

  insert into partnerships (
    workspace_id, creator_id, name, status, start_date, currency,
    operator_share_bps, creator_share_bps, capital_operator_cents, capital_creator_cents, notes
  ) values (
    p_workspace, v_c1, 'Academia María', 'active', current_date - 120, v_cur,
    4000, 6000, 100000, 0, 'Operador aporta capital inicial y pauta; creadora produce el contenido.'
  ) returning id into v_pa1;

  insert into partnerships (
    workspace_id, creator_id, name, status, start_date, currency,
    operator_share_bps, creator_share_bps, capital_operator_cents, capital_creator_cents, notes
  ) values (
    p_workspace, v_c2, 'Mentoría Andrés', 'active', current_date - 90, v_cur,
    5000, 5000, 0, 0, 'Reparto 50/50 sin capital inicial.'
  ) returning id into v_pa2;

  insert into partnership_versions (
    workspace_id, partnership_id, version, effective_from, operator_share_bps, creator_share_bps,
    deduct_expenses, recover_capital, terms, notes, is_current
  ) values
    (p_workspace, v_pa1, 1, current_date - 120, 4000, 6000, true, true,
     '{"excluye":"gastos no deducibles","periodo":"mensual"}'::jsonb, 'Condiciones iniciales', true),
    (p_workspace, v_pa2, 1, current_date - 90, 5000, 5000, true, true,
     '{"excluye":"gastos no deducibles","periodo":"mensual"}'::jsonb, 'Condiciones iniciales', true);

  insert into products (workspace_id, partnership_id, name, kind, status, price_cents, currency, launch_date)
  values (p_workspace, v_pa1, 'Curso Marketing Digital', 'course', 'live', 29700, v_cur, current_date - 100)
  returning id into v_pr1;

  insert into products (workspace_id, partnership_id, name, kind, status, price_cents, currency, launch_date)
  values (p_workspace, v_pa1, 'Mentoría 1:1', 'mentorship', 'live', 69700, v_cur, current_date - 80)
  returning id into v_pr2;

  insert into products (workspace_id, partnership_id, name, kind, status, price_cents, currency, launch_date)
  values (p_workspace, v_pa2, 'Ebook Productividad', 'ebook', 'live', 9700, v_cur, current_date - 70)
  returning id into v_pr3;

  insert into products (workspace_id, partnership_id, name, kind, status, price_cents, currency, launch_date)
  values (p_workspace, v_pa2, 'Membresía Club', 'membership', 'live', 19700, v_cur, current_date - 60)
  returning id into v_pr4;

  -- 60 sales spread over the last 90 days
  for v_i in 1..60 loop
    v_product := case v_i % 4
      when 0 then v_pr1
      when 1 then v_pr2
      when 2 then v_pr3
      else v_pr4
    end;
    select price_cents into v_amount from products where id = v_product;
    v_days := (v_i * 3) % 90;

    v_sale := register_sale(
      p_workspace,
      v_product,
      'approved',
      v_amount,
      v_cur,
      round(v_amount * 0.10)::bigint,
      0,
      'other',
      'demo-' || v_i,
      'DEMO-' || v_i,
      v_names[1 + (v_i % array_length(v_names, 1))],
      'demo' || v_i || '@example.com',
      null,
      1,
      now() - (v_days || ' days')::interval,
      'settled',
      jsonb_build_object('demo', true)
    );

    if v_i % 11 = 0 then
      perform update_sale_status(v_sale, 'refunded');
      v_refunds := v_refunds + 1;
    end if;
  end loop;

  perform create_expense(
    p_workspace, 'Publicidad Meta Ads', 150000, v_cur, 'expense', v_bank,
    v_pa1, v_pr1, v_cat_ads, 'operator', true, now() - interval '22 days', null
  );
  perform create_expense(
    p_workspace, 'Herramientas de edición', 40000, v_cur, 'expense', v_bank,
    v_pa2, v_pr3, v_cat_tools, 'operator', true, now() - interval '15 days', null
  );
  perform create_expense(
    p_workspace, 'Producción de contenido', 60000, v_cur, 'expense', null,
    v_pa1, v_pr2, v_cat_prod, 'creator', true, now() - interval '10 days', null
  );

  -- Close and pay last month for the first partnership
  v_last_month_end := (date_trunc('month', current_date) - interval '1 day')::date;
  v_last_month_start := date_trunc('month', v_last_month_end)::date;
  v_settlement := create_settlement(v_pa1, v_last_month_start, v_last_month_end, 'Cierre de demostración');
  perform approve_settlement(v_settlement);
  perform pay_settlement(v_settlement, v_bank, 'DEMO-PAGO-001', now() - interval '2 days');

  return jsonb_build_object(
    'creators', 2,
    'partnerships', 2,
    'products', 4,
    'sales', 60,
    'refunds', v_refunds,
    'expenses', 3,
    'settlement_id', v_settlement,
    'currency', v_cur
  );
end $$;

revoke all on function seed_demo_data(uuid) from public;
grant execute on function seed_demo_data(uuid) to authenticated;

commit;


begin;

-- >>> 0008_funding.sql
-- ============================================================================
-- 0008 Hotmart funding milestones
-- Separates sale, approval, Hotmart settlement, withdrawal and bank receipt.
-- ============================================================================

create or replace function update_sale_funding(
  p_sale uuid,
  p_status hotmart_funding_status,
  p_date timestamptz default now()
) returns void language plpgsql security definer set search_path = public as $$
declare
  v_sale sales;
begin
  select * into v_sale from sales where id = p_sale for update;
  if not found then raise exception 'Venta no encontrada.' using errcode = '22023'; end if;
  perform assert_operator(v_sale.workspace_id);

  update sales set
    hotmart_funding_status = p_status,
    settled_at = case when p_status in ('settled','withdrawn','banked') then coalesce(settled_at, p_date) else settled_at end,
    withdrawn_at = case when p_status in ('withdrawn','banked') then coalesce(withdrawn_at, p_date) else withdrawn_at end,
    banked_at = case when p_status = 'banked' then coalesce(banked_at, p_date) else banked_at end
  where id = p_sale;
end $$;

revoke all on function update_sale_funding(uuid, hotmart_funding_status, timestamptz) from public;
grant execute on function update_sale_funding(uuid, hotmart_funding_status, timestamptz) to authenticated;

commit;


begin;

-- >>> 0009_mfa.sql
-- ============================================================================
-- 0009 Two-factor authentication enforcement
-- A user with a verified TOTP factor can only access workspace data with an
-- AAL2 session. Users without MFA keep working normally.
-- ============================================================================

create or replace function user_has_verified_mfa(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from auth.mfa_factors
    where user_id = p_user and status = 'verified'
  );
$$;

create or replace function is_workspace_member(p_workspace uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from workspace_members
    where workspace_id = p_workspace
      and user_id = auth.uid()
      and (
        not user_has_verified_mfa(auth.uid())
        or coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
      )
  );
$$;

create or replace function has_workspace_role(p_workspace uuid, p_roles workspace_role[])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from workspace_members
    where workspace_id = p_workspace
      and user_id = auth.uid()
      and role = any (p_roles)
      and (
        not user_has_verified_mfa(auth.uid())
        or coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
      )
  );
$$;

commit;


begin;

-- >>> 0010_hardening.sql
-- ============================================================================
-- 0010 Security hardening
-- Internal finance helpers must not be callable through the public RPC API.
-- ============================================================================

revoke all on function assert_member(uuid) from public, anon, authenticated;
revoke all on function assert_operator(uuid) from public, anon, authenticated;
revoke all on function ws_base_currency(uuid) from public, anon, authenticated;
revoke all on function fx_rate_lookup(uuid, character(3), character(3), date) from public, anon, authenticated;
revoke all on function convert_cents(uuid, bigint, character(3), character(3), date) from public, anon, authenticated;
revoke all on function ensure_account(uuid, account_kind, character(3)) from public, anon, authenticated;
revoke all on function post_sale_ledger(uuid) from public, anon, authenticated;
revoke all on function user_has_verified_mfa(uuid) from public, anon, authenticated;

commit;


begin;

-- >>> 0011_partial_refund_status.sql
-- Hotmart exposes PARTIALLY_REFUNDED as a purchase status.
-- Keep this enum change isolated so PostgreSQL commits it before later migrations use it.
alter type sale_status add value if not exists 'partially_refunded';

commit;


begin;

-- >>> 0012_refund_accounting.sql
-- Safe cumulative refund accounting. A partial refund is posted only when its
-- amount has been independently verified and stored in refund_cents.
alter table sales
  add column if not exists refund_cents bigint not null default 0
    check (refund_cents >= 0 and refund_cents <= gross_cents);

create or replace function normalize_sale_refund_amount()
returns trigger language plpgsql set search_path = public as $$
declare
  v_raw_amount text;
  v_amount bigint;
begin
  if new.status in ('partially_refunded', 'refunded', 'chargeback') and new.refunded_at is null then
    new.refunded_at := now();
  end if;
  if new.status in ('refunded', 'chargeback') then
    new.refund_cents := new.gross_cents;
  elsif new.status = 'partially_refunded' then
    -- Internal reconciliation key. It is deliberately not inferred from
    -- purchase.full_price, which is the purchase total, not the refund amount.
    v_raw_amount := new.raw ->> 'ipo_refund_amount_cents';
    if v_raw_amount ~ '^[0-9]{1,18}$' then
      v_amount := v_raw_amount::bigint;
      if v_amount > new.gross_cents then
        raise exception 'El importe reembolsado no puede superar el valor bruto.' using errcode = '22023';
      end if;
      new.refund_cents := greatest(coalesce(old.refund_cents, 0), v_amount);
    else
      new.refund_cents := coalesce(old.refund_cents, 0);
    end if;
  else
    new.refund_cents := coalesce(old.refund_cents, 0);
  end if;
  return new;
end $$;

drop trigger if exists sales_normalize_refund_amount on sales;
create trigger sales_normalize_refund_amount
before insert or update of status, gross_cents, raw, refunded_at on sales
for each row execute function normalize_sale_refund_amount();

-- Preserve amounts already represented by historical full-refund/chargeback entries.
update sales set refund_cents = gross_cents
where status in ('refunded', 'chargeback') and refund_cents = 0;

create or replace function post_sale_ledger(p_sale_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_sale sales;
  v_base char(3);
  v_rate numeric;
  v_account uuid;
  v_refunded bigint := 0;
  v_delta bigint := 0;
begin
  select * into v_sale from sales where id = p_sale_id for update;
  if not found then return; end if;

  v_base := ws_base_currency(v_sale.workspace_id);
  v_rate := fx_rate_lookup(v_sale.workspace_id, v_sale.currency, v_base, v_sale.sale_date::date);
  if v_rate is null and v_sale.currency <> v_base then
    raise exception 'Falta la tasa % -> % para la venta del %.', v_sale.currency, v_base,
      to_char(v_sale.sale_date, 'YYYY-MM-DD') using errcode = '22023';
  end if;
  v_rate := coalesce(v_rate, 1);
  v_account := ensure_account(v_sale.workspace_id, 'hotmart', v_sale.currency);

  if v_sale.status in ('approved', 'partially_refunded', 'refunded', 'chargeback') then
    if not exists (
      select 1 from ledger_entries
      where reference_type = 'sale' and reference_id = v_sale.id and movement_type = 'sale_income'
    ) then
      perform post_ledger_entry(v_sale.workspace_id, v_account, 'inflow', 'sale_income', v_sale.gross_cents,
        v_sale.currency, v_rate, 'Venta ' || coalesce(v_sale.transaction_code, v_sale.external_id, 'manual'),
        'sale', v_sale.id, null, null, v_sale.sale_date);
      if v_sale.fee_cents > 0 then
        perform post_ledger_entry(v_sale.workspace_id, v_account, 'outflow', 'platform_fee', v_sale.fee_cents,
          v_sale.currency, v_rate, 'Comisión Hotmart ' || coalesce(v_sale.transaction_code, ''),
          'sale', v_sale.id, null, null, v_sale.sale_date);
      end if;
      if v_sale.affiliate_cents > 0 then
        perform post_ledger_entry(v_sale.workspace_id, v_account, 'outflow', 'affiliate_fee', v_sale.affiliate_cents,
          v_sale.currency, v_rate, 'Comisión de afiliado ' || coalesce(v_sale.transaction_code, ''),
          'sale', v_sale.id, null, null, v_sale.sale_date);
      end if;
    end if;
  end if;

  select coalesce(sum(amount_cents), 0) into v_refunded
  from ledger_entries
  where reference_type = 'sale' and reference_id = v_sale.id
    and movement_type = 'refund' and direction = 'outflow';

  v_delta := greatest(coalesce(v_sale.refund_cents, 0) - v_refunded, 0);
  if v_delta > 0 then
    perform post_ledger_entry(v_sale.workspace_id, v_account, 'outflow', 'refund', v_delta,
      v_sale.currency, v_rate,
      case when v_sale.status = 'partially_refunded' then 'Reembolso parcial ' else 'Reembolso ' end
        || coalesce(v_sale.transaction_code, ''),
      'sale', v_sale.id, null, null, coalesce(v_sale.refunded_at, now()));
  end if;

  -- Fee and affiliate commissions are not automatically credited back: the
  -- documented webhook payload does not provide a verified refunded-fee amount.

end $$;

revoke all on function normalize_sale_refund_amount() from public, anon, authenticated;

create or replace function record_partial_refund(p_sale uuid, p_refund_cents bigint)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_sale sales;
begin
  select * into v_sale from sales where id = p_sale for update;
  if not found then raise exception 'Venta no encontrada.' using errcode = '22023'; end if;
  perform assert_operator(v_sale.workspace_id);
  if v_sale.status not in ('partially_refunded', 'approved') then
    raise exception 'La venta no está en un estado que admita conciliación de reembolso parcial.' using errcode = '22023';
  end if;
  if p_refund_cents is null or p_refund_cents <= 0 or p_refund_cents > v_sale.gross_cents then
    raise exception 'El reembolso acumulado debe ser mayor que cero y no superar el valor bruto.' using errcode = '22023';
  end if;
  if p_refund_cents < coalesce(v_sale.refund_cents, 0) then
    raise exception 'El importe acumulado no puede ser menor que lo ya contabilizado.' using errcode = '22023';
  end if;
  update sales set
    status = case when p_refund_cents = gross_cents then 'refunded'::sale_status else 'partially_refunded'::sale_status end,
    raw = jsonb_set(coalesce(raw, '{}'::jsonb), '{ipo_refund_amount_cents}', to_jsonb(p_refund_cents::text), true),
    refunded_at = coalesce(refunded_at, now())
  where id = p_sale;
  perform post_sale_ledger(p_sale);
end $$;

revoke all on function record_partial_refund(uuid, bigint) from public, anon;
grant execute on function record_partial_refund(uuid, bigint) to authenticated;

commit;
