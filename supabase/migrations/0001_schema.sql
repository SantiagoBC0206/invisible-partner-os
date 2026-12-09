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
