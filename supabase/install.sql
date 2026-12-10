-- ============================================================================
-- INVISIBLE PARTNER OS — instalador único
-- Generado desde supabase/migrations el 2026-12-10T03:50:30.075Z
-- Pégalo completo en Supabase → SQL Editor y ejecútalo una sola vez.
-- Cada migración se ejecuta en su propia transacción.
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
        then convert_cents(v_p.workspace_id, s.refund_cents, s.currency, v_currency, s.refunded_at::date) end), 0)::bigint as refunds,
      coalesce(sum(case when s.approved_at >= p_from and s.approved_at < (p_to + 1)
        then convert_cents(v_p.workspace_id, s.fee_cents + s.affiliate_cents, s.currency, v_currency, s.approved_at::date) end), 0)::bigint as fees,
      coalesce(sum(case when s.refunded_at >= p_from and s.refunded_at < (p_to + 1)
        and s.refund_cents >= s.gross_cents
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
           s.approved_at, s.refunded_at, coalesce(s.refund_cents, 0) as refund_cents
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
    if r.refunded_at >= p_from and r.refunded_at < (p_to + 1) and r.refund_cents > 0 then
      v_refunds := v_refunds + convert_cents(p_workspace, r.refund_cents, r.currency, v_base, r.refunded_at::date);
      if r.refund_cents >= r.gross_cents then
        v_fees := v_fees - convert_cents(p_workspace, r.fees, r.currency, v_base, r.refunded_at::date);
      end if;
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
      select s.gross_cents, s.fee_cents + s.affiliate_cents as fees, s.currency,
             s.refunded_at, coalesce(s.refund_cents, 0) as refund_cents
      from sales s where s.workspace_id = p_workspace
        and s.refunded_at >= v_month and s.refunded_at < (v_month + interval '1 month')
    loop
      if r.refund_cents > 0 then
        m_net := m_net - convert_cents(
          p_workspace,
          r.refund_cents - case when r.refund_cents >= r.gross_cents then r.fees else 0 end,
          r.currency, v_base, r.refunded_at::date
        );
      end if;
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
      sum(convert_cents(p_workspace, s.net_cents - s.refund_cents, s.currency, v_base, s.approved_at::date))::bigint as net_cents,
      count(*)::int as sales_count
    from sales s join products p on p.id = s.product_id
    where s.workspace_id = p_workspace
      and s.status in ('approved','partially_refunded','refunded','chargeback')
      and s.approved_at >= p_from and s.approved_at < (p_to + 1)
    group by p.id, p.name
    order by sum(convert_cents(p_workspace, s.net_cents - s.refund_cents, s.currency, v_base, s.approved_at::date)) desc
    limit 5
  ) t;

  select coalesce(jsonb_agg(t), '[]'::jsonb) into v_partnerships from (
    select pa.id, pa.name, c.name as creator_name, pa.currency,
      coalesce(sum(case when s.status in ('approved','partially_refunded','refunded','chargeback')
        then convert_cents(p_workspace, s.net_cents - s.refund_cents, s.currency, pa.currency, s.approved_at::date)
        else 0 end), 0)::bigint as net_cents,
      count(s.id)::int as sales_count,
      pa.operator_share_bps, pa.creator_share_bps
    from partnerships pa
    join creators c on c.id = pa.creator_id
    left join sales s on s.partnership_id = pa.id and s.approved_at >= p_from and s.approved_at < (p_to + 1)
    where pa.workspace_id = p_workspace
    group by pa.id, pa.name, c.name, pa.currency, pa.operator_share_bps, pa.creator_share_bps
    order by coalesce(sum(case when s.status in ('approved','partially_refunded','refunded','chargeback')
      then convert_cents(p_workspace, s.net_cents - s.refund_cents, s.currency, pa.currency, s.approved_at::date)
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
-- Keep this enum addition in its own transaction so PostgreSQL commits it
-- before later migrations and functions reference the new value.
alter type sale_status add value if not exists 'partially_refunded';

commit;


begin;

-- >>> 0012_roadmap_v2.sql
-- ============================================================================
-- INVISIBLE PARTNER OS — 0012 Roadmap 2.0
-- Private access, portfolio, payments/obligations, safe deletion, per-workspace
-- Hotmart connections, AI assistant, branding and operational preferences.
-- All money stays in integer minor units; quantities use numeric(24,8).
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Workspace and profile preferences
-- ---------------------------------------------------------------------------
alter table workspaces add column if not exists country char(2) not null default 'CO';
alter table workspaces add column if not exists timezone text not null default 'America/Bogota';
alter table workspaces add column if not exists locale text not null default 'es-CO';
alter table workspaces add column if not exists brand_color text not null default '#10b981';
alter table workspaces add column if not exists logo_url text;
alter table workspaces add column if not exists document_prefix text not null default 'IPO';
alter table workspaces add column if not exists fiscal_year_start integer not null default 1;
alter table workspaces add column if not exists notification_prefs jsonb not null default '{"in_app":true,"email":false,"weekly_digest":true}'::jsonb;

alter table profiles add column if not exists theme text not null default 'system';
alter table profiles add column if not exists locale text not null default 'es-CO';
alter table profiles add column if not exists timezone text not null default 'America/Bogota';
alter table profiles add column if not exists notification_prefs jsonb not null default '{"in_app":true,"email":false}'::jsonb;

alter table sales add column if not exists deleted_at timestamptz;
alter table sales add column if not exists void_reason text;
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'sales' and column_name = 'refunded_cents'
  ) and not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'sales' and column_name = 'refund_cents'
  ) then
    alter table sales rename column refunded_cents to refund_cents;
  end if;
end $$;
alter table sales add column if not exists refund_cents bigint not null default 0
  check (refund_cents >= 0 and refund_cents <= gross_cents);
alter table expenses add column if not exists voided_at timestamptz;
alter table expenses add column if not exists void_reason text;

update sales set refund_cents = gross_cents
where status in ('refunded','chargeback') and refund_cents = 0;

update sales set approved_at = coalesce(sale_date, created_at, now())
where status in ('partially_refunded','refunded','chargeback') and approved_at is null;

create or replace function sales_refund_cents_guard() returns trigger
language plpgsql as $$
begin
  if new.status in ('refunded','chargeback') then
    new.refund_cents := greatest(coalesce(new.refund_cents, 0), new.gross_cents);
    new.refunded_at := coalesce(new.refunded_at, now());
  elsif new.status = 'partially_refunded' then
    if tg_op = 'UPDATE' then
      new.refund_cents := least(
        new.gross_cents,
        greatest(coalesce(old.refund_cents, 0), coalesce(new.refund_cents, 0))
      );
    else
      new.refund_cents := least(new.gross_cents, coalesce(new.refund_cents, 0));
    end if;
    new.refunded_at := coalesce(new.refunded_at, now());
  elsif tg_op = 'UPDATE' then
    new.refund_cents := coalesce(new.refund_cents, old.refund_cents, 0);
  end if;
  if new.refund_cents > 0 and new.refund_cents < new.gross_cents
     and new.status = 'approved' then
    new.status := 'partially_refunded';
  elsif new.refund_cents >= new.gross_cents
     and new.status in ('approved', 'partially_refunded') then
    new.status := 'refunded';
  end if;
  return new;
end $$;

drop trigger if exists sales_refunded_cents_guard on sales;
drop trigger if exists sales_normalize_refund_amount on sales;
drop trigger if exists sales_refund_cents_guard on sales;
create trigger sales_refund_cents_guard
before insert or update of status, gross_cents, refund_cents on sales
for each row execute function sales_refund_cents_guard();

-- A sale that was partially or fully refunded was necessarily approved at
-- some point. Preserve an approval timestamp so reporting still sees it.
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
  if new.status in ('approved', 'partially_refunded', 'refunded', 'chargeback')
     and new.approved_at is null then
    new.approved_at := coalesce(new.sale_date, now());
  end if;
  return new;
end $$;

alter table hotmart_events add column if not exists connection_id uuid;
alter table sync_runs add column if not exists connection_id uuid;

create index if not exists sales_active_workspace_idx
  on sales (workspace_id, sale_date desc) where deleted_at is null;
create index if not exists expenses_active_workspace_idx
  on expenses (workspace_id, incurred_at desc) where voided_at is null;

-- Hotmart sales without a known product always go to the review inbox. When a
-- product is assigned, inherit its partnership/creator and close the review.
create or replace function sales_classification_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_product products; v_partnership partnerships;
begin
  if new.product_id is not null then
    select * into v_product from products where id = new.product_id and workspace_id = new.workspace_id;
    if found then
      new.partnership_id := coalesce(new.partnership_id, v_product.partnership_id);
      if v_product.partnership_id is not null then
        select * into v_partnership from partnerships where id = v_product.partnership_id;
        new.creator_id := coalesce(new.creator_id, v_partnership.creator_id);
      end if;
    end if;
    new.classification_status := 'classified';
    new.review_reason := null;
  elsif new.source = 'hotmart' then
    new.classification_status := 'review';
    new.review_reason := coalesce(new.review_reason, 'Producto de Hotmart no identificado');
  end if;
  return new;
end $$;

drop trigger if exists sales_classification_guard on sales;
create trigger sales_classification_guard
before insert or update of product_id, source on sales
for each row execute function sales_classification_guard();

-- ---------------------------------------------------------------------------
-- Private registration (no public signup)
-- ---------------------------------------------------------------------------
create table if not exists authorized_emails (
  id uuid primary key default gen_random_uuid(),
  email citext not null,
  workspace_id uuid not null references workspaces (id) on delete cascade,
  role workspace_role not null default 'viewer',
  invited_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  consumed_at timestamptz,
  unique (email, workspace_id)
);

alter table authorized_emails enable row level security;

drop policy if exists authorized_emails_select on authorized_emails;
create policy authorized_emails_select on authorized_emails for select to authenticated
using (has_workspace_role(workspace_id, array['owner','admin']::workspace_role[]));

create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_invite authorized_emails;
  v_workspace uuid;
  v_name text;
  v_existing integer;
begin
  v_name := coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1));

  insert into profiles (id, email, full_name)
  values (new.id, new.email, v_name)
  on conflict (id) do nothing;

  -- Every pending invitation for this email becomes a membership.
  for v_invite in
    select * from authorized_emails
    where lower(email::text) = lower(new.email) and consumed_at is null
    order by created_at
    for update
  loop
    insert into workspace_members (workspace_id, user_id, role)
    values (v_invite.workspace_id, new.id, v_invite.role)
    on conflict (workspace_id, user_id) do update set role = excluded.role;

    update authorized_emails set consumed_at = now() where id = v_invite.id;
  end loop;

  if not exists (select 1 from workspace_members where user_id = new.id) then
    select count(*) into v_existing from profiles where id <> new.id;
    if v_existing > 0 then
      raise exception 'El registro es privado. Solicita una invitación al administrador de tu espacio de trabajo.'
        using errcode = '42501';
    end if;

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

-- ---------------------------------------------------------------------------
-- Portfolio (stocks and other financial assets, manual valuation)
-- ---------------------------------------------------------------------------
create table if not exists portfolios (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  currency char(3) not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  broker text,
  notes text,
  is_active boolean not null default true,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists portfolios_workspace_idx on portfolios (workspace_id, is_active);

create table if not exists portfolio_assets (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  portfolio_id uuid not null references portfolios (id) on delete cascade,
  symbol text not null,
  name text not null,
  exchange text,
  currency char(3) not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  current_price_cents bigint not null default 0 check (current_price_cents >= 0),
  price_updated_at timestamptz,
  price_source text not null default 'manual',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (portfolio_id, symbol)
);
create index if not exists portfolio_assets_workspace_idx on portfolio_assets (workspace_id, portfolio_id);

create table if not exists portfolio_transactions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  portfolio_id uuid not null references portfolios (id) on delete cascade,
  asset_id uuid references portfolio_assets (id) on delete restrict,
  kind text not null check (kind in ('buy','sell','dividend','fee','contribution','withdrawal')),
  quantity numeric(24,8) not null default 0 check (quantity >= 0),
  price_cents bigint not null default 0 check (price_cents >= 0),
  fee_cents bigint not null default 0 check (fee_cents >= 0),
  amount_cents bigint not null default 0 check (amount_cents >= 0),
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  account_id uuid references financial_accounts (id) on delete set null,
  ledger_entry_id uuid references ledger_entries (id) on delete set null,
  traded_at timestamptz not null default now(),
  notes text,
  external_id text,
  voided_at timestamptz,
  void_reason text,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now()
);
create index if not exists portfolio_tx_workspace_idx on portfolio_transactions (workspace_id, traded_at desc);
create index if not exists portfolio_tx_asset_idx on portfolio_transactions (asset_id, traded_at);
create unique index if not exists portfolio_tx_external_unique
  on portfolio_transactions (portfolio_id, external_id) where external_id is not null;

alter table portfolios enable row level security;
alter table portfolio_assets enable row level security;
alter table portfolio_transactions enable row level security;

drop policy if exists portfolios_select on portfolios;
create policy portfolios_select on portfolios for select to authenticated using (is_workspace_member(workspace_id));
drop policy if exists portfolios_write on portfolios;
create policy portfolios_write on portfolios for all to authenticated
using (has_workspace_role(workspace_id, array['owner','admin','operator']::workspace_role[]))
with check (has_workspace_role(workspace_id, array['owner','admin','operator']::workspace_role[]));

drop policy if exists portfolio_assets_select on portfolio_assets;
create policy portfolio_assets_select on portfolio_assets for select to authenticated using (is_workspace_member(workspace_id));
drop policy if exists portfolio_assets_write on portfolio_assets;
create policy portfolio_assets_write on portfolio_assets for all to authenticated
using (has_workspace_role(workspace_id, array['owner','admin','operator']::workspace_role[]))
with check (has_workspace_role(workspace_id, array['owner','admin','operator']::workspace_role[]));

drop policy if exists portfolio_tx_select on portfolio_transactions;
create policy portfolio_tx_select on portfolio_transactions for select to authenticated using (is_workspace_member(workspace_id));
-- Writes go through register_portfolio_transaction / void_portfolio_transaction.

create or replace function save_portfolio(
  p_workspace uuid, p_name text, p_currency char(3) default 'USD',
  p_broker text default null, p_id uuid default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  perform assert_operator(p_workspace);
  if p_name is null or length(trim(p_name)) = 0 then
    raise exception 'El nombre de la cartera es obligatorio.' using errcode = '22023';
  end if;

  if p_id is null then
    insert into portfolios (workspace_id, name, currency, broker, created_by)
    values (p_workspace, trim(p_name), p_currency, nullif(trim(coalesce(p_broker,'')), ''), auth.uid())
    returning id into v_id;
  else
    update portfolios
    set name = trim(p_name), currency = p_currency, broker = nullif(trim(coalesce(p_broker,'')), '')
    where id = p_id and workspace_id = p_workspace
    returning id into v_id;
    if v_id is null then raise exception 'Cartera no encontrada.' using errcode = '22023'; end if;
  end if;
  return v_id;
end $$;

create or replace function save_portfolio_asset(
  p_workspace uuid, p_portfolio uuid, p_symbol text, p_name text,
  p_exchange text default null, p_currency char(3) default 'USD',
  p_price_cents bigint default 0, p_id uuid default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  perform assert_operator(p_workspace);
  if not exists (select 1 from portfolios where id = p_portfolio and workspace_id = p_workspace) then
    raise exception 'Cartera no encontrada.' using errcode = '22023';
  end if;
  if p_symbol is null or length(trim(p_symbol)) = 0 then
    raise exception 'El símbolo es obligatorio.' using errcode = '22023';
  end if;

  if p_id is null then
    insert into portfolio_assets (
      workspace_id, portfolio_id, symbol, name, exchange, currency,
      current_price_cents, price_updated_at, price_source
    ) values (
      p_workspace, p_portfolio, upper(trim(p_symbol)), trim(p_name), nullif(trim(coalesce(p_exchange,'')), ''),
      p_currency, greatest(coalesce(p_price_cents,0),0),
      case when coalesce(p_price_cents,0) > 0 then now() else null end, 'manual'
    )
    on conflict (portfolio_id, symbol) do update
      set name = excluded.name, exchange = excluded.exchange,
          current_price_cents = case when excluded.current_price_cents > 0 then excluded.current_price_cents else portfolio_assets.current_price_cents end,
          price_updated_at = case when excluded.current_price_cents > 0 then now() else portfolio_assets.price_updated_at end
    returning id into v_id;
  else
    update portfolio_assets
    set symbol = upper(trim(p_symbol)), name = trim(p_name), exchange = nullif(trim(coalesce(p_exchange,'')), ''),
        currency = p_currency,
        current_price_cents = case when coalesce(p_price_cents,0) > 0 then p_price_cents else current_price_cents end,
        price_updated_at = case when coalesce(p_price_cents,0) > 0 then now() else price_updated_at end
    where id = p_id and workspace_id = p_workspace and portfolio_id = p_portfolio
    returning id into v_id;
    if v_id is null then raise exception 'Activo no encontrado.' using errcode = '22023'; end if;
  end if;
  return v_id;
end $$;

create or replace function register_portfolio_transaction(
  p_workspace uuid,
  p_portfolio uuid,
  p_asset uuid,
  p_kind text,
  p_quantity numeric default 0,
  p_price_cents bigint default 0,
  p_fee_cents bigint default 0,
  p_amount_cents bigint default 0,
  p_currency char(3) default 'USD',
  p_account uuid default null,
  p_traded_at timestamptz default now(),
  p_notes text default null,
  p_external_id text default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_asset portfolio_assets;
  v_portfolio portfolios;
  v_total bigint;
  v_direction movement_direction;
  v_movement movement_type;
  v_description text;
  v_available numeric;
begin
  perform assert_operator(p_workspace);
  select * into v_portfolio from portfolios where id = p_portfolio and workspace_id = p_workspace;
  if not found then raise exception 'Cartera no encontrada.' using errcode = '22023'; end if;

  if p_kind not in ('buy','sell','dividend','fee','contribution','withdrawal') then
    raise exception 'Tipo de operación de cartera inválido.' using errcode = '22023';
  end if;

  if p_asset is not null then
    select * into v_asset from portfolio_assets where id = p_asset and workspace_id = p_workspace and portfolio_id = p_portfolio;
    if not found then raise exception 'Activo no encontrado en la cartera.' using errcode = '22023'; end if;
  elsif p_kind in ('buy','sell','dividend','fee') then
    raise exception 'Selecciona un activo para esta operación.' using errcode = '22023';
  end if;

  if p_kind in ('buy','sell') then
    if coalesce(p_quantity,0) <= 0 then raise exception 'La cantidad debe ser mayor que cero.' using errcode = '22023'; end if;
    if coalesce(p_price_cents,0) < 0 then raise exception 'El precio no puede ser negativo.' using errcode = '22023'; end if;
    v_total := round(p_quantity * p_price_cents)::bigint;
    if p_kind = 'buy' then
      v_total := v_total + greatest(coalesce(p_fee_cents,0),0);
      v_direction := 'outflow';
      v_movement := 'investment';
      v_description := 'Compra ' || v_asset.symbol;
    else
      v_total := v_total - greatest(coalesce(p_fee_cents,0),0);
      if v_total <= 0 then raise exception 'El valor neto de la venta debe ser mayor que cero.' using errcode = '22023'; end if;
      select coalesce(sum(case when kind = 'buy' then quantity when kind = 'sell' then -quantity else 0 end),0)
        into v_available
        from portfolio_transactions
        where asset_id = p_asset and voided_at is null;
      if v_available < p_quantity then
        raise exception 'No hay suficientes unidades disponibles (disponibles: %).', v_available using errcode = '22023';
      end if;
      v_direction := 'inflow';
      v_movement := 'adjustment';
      v_description := 'Venta ' || v_asset.symbol;
    end if;
  else
    if coalesce(p_amount_cents,0) <= 0 then
      raise exception 'El monto debe ser mayor que cero.' using errcode = '22023';
    end if;
    v_total := p_amount_cents;
    v_direction := case when p_kind in ('dividend','contribution') then 'inflow'::movement_direction else 'outflow'::movement_direction end;
    v_movement := case when p_kind = 'contribution' then 'capital_contribution'::movement_type
                       when p_kind = 'withdrawal' then 'capital_recovery'::movement_type
                       else 'adjustment'::movement_type end;
    v_description := case p_kind
      when 'dividend' then 'Dividendo ' || coalesce(v_asset.symbol, '')
      when 'fee' then 'Comisión de cartera ' || coalesce(v_asset.symbol, '')
      when 'contribution' then 'Aporte a cartera ' || v_portfolio.name
      else 'Retiro de cartera ' || v_portfolio.name end;
  end if;

  insert into portfolio_transactions (
    workspace_id, portfolio_id, asset_id, kind, quantity, price_cents, fee_cents,
    amount_cents, currency, account_id, traded_at, notes, external_id, created_by
  ) values (
    p_workspace, p_portfolio, p_asset, p_kind, coalesce(p_quantity,0), coalesce(p_price_cents,0),
    greatest(coalesce(p_fee_cents,0),0), v_total, p_currency, p_account, p_traded_at,
    nullif(trim(coalesce(p_notes,'')), ''), nullif(trim(coalesce(p_external_id,'')), ''), auth.uid()
  ) returning id into v_id;

  if p_account is not null then
    update portfolio_transactions
    set ledger_entry_id = post_ledger_entry(
      p_workspace, p_account, v_direction, v_movement, v_total, p_currency,
      null, v_description, 'portfolio_txn', v_id, null, null, p_traded_at
    )
    where id = v_id;
  end if;

  return v_id;
end $$;

create or replace function update_portfolio_price(
  p_asset uuid, p_price_cents bigint, p_source text default 'manual', p_at timestamptz default now()
) returns void language plpgsql security definer set search_path = public as $$
declare v_asset portfolio_assets;
begin
  select * into v_asset from portfolio_assets where id = p_asset for update;
  if not found then raise exception 'Activo no encontrado.' using errcode = '22023'; end if;
  perform assert_operator(v_asset.workspace_id);
  if p_price_cents is null or p_price_cents < 0 then
    raise exception 'El precio no puede ser negativo.' using errcode = '22023';
  end if;
  update portfolio_assets
  set current_price_cents = p_price_cents, price_updated_at = p_at,
      price_source = coalesce(nullif(p_source,''),'manual')
  where id = p_asset;
end $$;

create or replace function void_portfolio_transaction(p_txn uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_tx portfolio_transactions;
begin
  select * into v_tx from portfolio_transactions where id = p_txn for update;
  if not found then raise exception 'Operación de cartera no encontrada.' using errcode = '22023'; end if;
  perform assert_operator(v_tx.workspace_id);
  if v_tx.voided_at is not null then
    return jsonb_build_object('action','already_voided');
  end if;

  if v_tx.ledger_entry_id is not null then
    perform reverse_ledger_entry(v_tx.ledger_entry_id, coalesce(p_reason, 'Anulación de operación de cartera'));
  end if;
  update portfolio_transactions
  set voided_at = now(), void_reason = coalesce(p_reason, 'Anulada')
  where id = p_txn;
  return jsonb_build_object('action','voided');
end $$;

create or replace view portfolio_positions
with (security_invoker = true) as
with tx as (
  select * from portfolio_transactions where voided_at is null
),
buy as (
  select asset_id, sum(quantity) as qty, sum(amount_cents) as cost
  from tx where kind = 'buy' group by asset_id
),
sell as (
  select asset_id, sum(quantity) as qty, sum(amount_cents) as proceeds
  from tx where kind = 'sell' group by asset_id
)
select
  a.id as asset_id,
  a.workspace_id,
  a.portfolio_id,
  p.name as portfolio_name,
  p.currency as portfolio_currency,
  a.symbol,
  a.name,
  a.exchange,
  a.currency,
  a.current_price_cents,
  a.price_updated_at,
  a.price_source,
  coalesce(b.qty,0) - coalesce(s.qty,0) as quantity,
  case when coalesce(b.qty,0) > 0 then round(coalesce(b.cost,0) / b.qty)::bigint else 0 end as average_cost_cents,
  round(greatest(coalesce(b.qty,0) - coalesce(s.qty,0), 0) *
    (case when coalesce(b.qty,0) > 0 then coalesce(b.cost,0) / b.qty else 0 end))::bigint as invested_cents,
  round(greatest(coalesce(b.qty,0) - coalesce(s.qty,0), 0) * a.current_price_cents)::bigint as market_value_cents,
  (round(greatest(coalesce(b.qty,0) - coalesce(s.qty,0), 0) * a.current_price_cents)::bigint
    - round(greatest(coalesce(b.qty,0) - coalesce(s.qty,0), 0) *
      (case when coalesce(b.qty,0) > 0 then coalesce(b.cost,0) / b.qty else 0 end))::bigint) as unrealized_cents,
  (coalesce(s.proceeds,0) - round(coalesce(s.qty,0) *
    (case when coalesce(b.qty,0) > 0 then coalesce(b.cost,0) / b.qty else 0 end))::bigint) as realized_cents
from portfolio_assets a
join portfolios p on p.id = a.portfolio_id
left join buy b on b.asset_id = a.id
left join sell s on s.asset_id = a.id;

revoke all on portfolio_positions from public, anon;
grant select on portfolio_positions to authenticated;

-- ---------------------------------------------------------------------------
-- Payables and payments (replaces the standalone settlement workflow in UI)
-- ---------------------------------------------------------------------------
create table if not exists payables (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  beneficiary_type text not null default 'supplier' check (beneficiary_type in ('creator','supplier','third_party')),
  beneficiary_name text not null,
  creator_id uuid references creators (id) on delete set null,
  description text not null,
  amount_cents bigint not null check (amount_cents > 0),
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  due_date date,
  status text not null default 'pending' check (status in ('pending','partial','paid','void')),
  paid_cents bigint not null default 0 check (paid_cents >= 0),
  notes text,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists payables_workspace_idx on payables (workspace_id, status, due_date);

create table if not exists payments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  payable_id uuid references payables (id) on delete set null,
  settlement_id uuid references settlements (id) on delete set null,
  source text not null default 'payable' check (source in ('payable','settlement','manual')),
  beneficiary_type text not null default 'third_party' check (beneficiary_type in ('creator','supplier','third_party')),
  beneficiary_name text not null,
  amount_cents bigint not null check (amount_cents > 0),
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  account_id uuid references financial_accounts (id) on delete set null,
  paid_at timestamptz not null default now(),
  method text not null default 'bank',
  reference text,
  notes text,
  status text not null default 'posted' check (status in ('posted','void')),
  ledger_entry_id uuid references ledger_entries (id) on delete set null,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now()
);
create index if not exists payments_workspace_idx on payments (workspace_id, paid_at desc);
create unique index if not exists payments_reference_unique
  on payments (workspace_id, reference) where reference is not null and status = 'posted';

alter table payables enable row level security;
alter table payments enable row level security;

drop policy if exists payables_select on payables;
create policy payables_select on payables for select to authenticated using (is_workspace_member(workspace_id));
drop policy if exists payables_write on payables;
create policy payables_write on payables for all to authenticated
using (has_workspace_role(workspace_id, array['owner','admin','operator']::workspace_role[]))
with check (has_workspace_role(workspace_id, array['owner','admin','operator']::workspace_role[]));

drop policy if exists payments_select on payments;
create policy payments_select on payments for select to authenticated using (is_workspace_member(workspace_id));
-- Payments are written only through pay_payable / void_payment / settlement trigger.

create or replace function create_payable(
  p_workspace uuid, p_beneficiary_type text, p_beneficiary_name text, p_description text,
  p_amount_cents bigint, p_currency char(3), p_due_date date default null,
  p_creator_id uuid default null, p_notes text default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  perform assert_operator(p_workspace);
  if p_beneficiary_type not in ('creator','supplier','third_party') then
    raise exception 'Tipo de beneficiario inválido.' using errcode = '22023';
  end if;
  if p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'El monto debe ser mayor que cero.' using errcode = '22023';
  end if;
  insert into payables (
    workspace_id, beneficiary_type, beneficiary_name, creator_id, description,
    amount_cents, currency, due_date, notes, created_by
  ) values (
    p_workspace, p_beneficiary_type, trim(p_beneficiary_name), p_creator_id, trim(p_description),
    p_amount_cents, p_currency, p_due_date, nullif(trim(coalesce(p_notes,'')), ''), auth.uid()
  ) returning id into v_id;
  return v_id;
end $$;

create or replace function pay_payable(
  p_payable uuid, p_account uuid, p_amount_cents bigint,
  p_reference text default null, p_paid_at timestamptz default now(), p_method text default 'bank',
  p_notes text default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_payable payables;
  v_payment uuid;
  v_remaining bigint;
  v_entry uuid;
begin
  select * into v_payable from payables where id = p_payable for update;
  if not found then raise exception 'Obligación no encontrada.' using errcode = '22023'; end if;
  perform assert_operator(v_payable.workspace_id);
  if v_payable.status in ('paid','void') then
    raise exception 'La obligación ya está pagada o anulada.' using errcode = '22023';
  end if;
  v_remaining := v_payable.amount_cents - v_payable.paid_cents;
  if p_amount_cents is null or p_amount_cents <= 0 or p_amount_cents > v_remaining then
    raise exception 'El pago debe ser mayor que cero y no superar el saldo pendiente (%).', v_remaining using errcode = '22023';
  end if;

  insert into payments (
    workspace_id, payable_id, source, beneficiary_type, beneficiary_name, amount_cents,
    currency, account_id, paid_at, method, reference, notes, created_by
  ) values (
    v_payable.workspace_id, p_payable, 'payable', v_payable.beneficiary_type, v_payable.beneficiary_name,
    p_amount_cents, v_payable.currency, p_account, p_paid_at, coalesce(nullif(p_method,''),'bank'),
    nullif(trim(coalesce(p_reference,'')), ''), nullif(trim(coalesce(p_notes,'')), ''), auth.uid()
  ) returning id into v_payment;

  v_entry := post_ledger_entry(
    v_payable.workspace_id, p_account, 'outflow', 'settlement_payment', p_amount_cents,
    v_payable.currency, null, 'Pago a ' || v_payable.beneficiary_name || ': ' || v_payable.description,
    'payment', v_payment, null, null, p_paid_at
  );

  update payments set ledger_entry_id = v_entry where id = v_payment;
  update payables
  set paid_cents = paid_cents + p_amount_cents,
      status = case when paid_cents + p_amount_cents >= amount_cents then 'paid' else 'partial' end
  where id = p_payable;

  if not exists (
    select 1 from documents
    where workspace_id = v_payable.workspace_id and entity_type = 'payment'
      and entity_id = v_payment and status <> 'void'
  ) then
    insert into documents (
      workspace_id, kind, entity_type, entity_id, counterparty_name, issue_date, status,
      currency, subtotal_cents, tax_cents, total_cents, notes, line_items, created_by
    ) values (
      v_payable.workspace_id, 'receipt', 'payment', v_payment, v_payable.beneficiary_name,
      coalesce(p_paid_at, now())::date, 'issued', v_payable.currency, p_amount_cents, 0, p_amount_cents,
      'Comprobante de pago: ' || v_payable.description,
      jsonb_build_array(jsonb_build_object(
        'description', v_payable.description,
        'quantity', 1, 'unit_cents', p_amount_cents, 'total_cents', p_amount_cents
      )), auth.uid()
    );
  end if;

  return v_payment;
end $$;

create or replace function void_payment(p_payment uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_payment payments;
begin
  select * into v_payment from payments where id = p_payment for update;
  if not found then raise exception 'Pago no encontrado.' using errcode = '22023'; end if;
  perform assert_operator(v_payment.workspace_id);
  if v_payment.status = 'void' then return jsonb_build_object('action','already_voided'); end if;

  if v_payment.ledger_entry_id is not null then
    perform reverse_ledger_entry(v_payment.ledger_entry_id, coalesce(p_reason, 'Anulación de pago'));
  end if;
  update payments set status = 'void', notes = coalesce(notes || E'\n', '') || 'Anulado: ' || coalesce(p_reason,'')
  where id = p_payment;

  update documents
  set status = 'void',
      notes = coalesce(notes || E'\n', '') || 'Comprobante anulado: ' || coalesce(p_reason, '')
  where workspace_id = v_payment.workspace_id
    and entity_type = 'payment' and entity_id = p_payment and status <> 'void';

  if v_payment.payable_id is not null then
    update payables
    set paid_cents = greatest(paid_cents - v_payment.amount_cents, 0),
        status = case when greatest(paid_cents - v_payment.amount_cents, 0) = 0 then 'pending' else 'partial' end
    where id = v_payment.payable_id;
  end if;

  if v_payment.settlement_id is not null then
    update settlements
    set status = 'approved', paid_at = null, paid_account_id = null, payment_reference = null
    where id = v_payment.settlement_id and status = 'paid';
  end if;

  return jsonb_build_object('action','voided');
end $$;

create or replace function record_settlement_payment() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_entry uuid;
  v_creator text;
begin
  if new.status = 'paid' and coalesce(old.status,'') <> 'paid' then
    select e.id into v_entry from ledger_entries e
    where e.reference_type = 'settlement' and e.reference_id = new.id
      and e.movement_type = 'settlement_payment'
    order by e.created_at desc limit 1;

    select c.name into v_creator
    from partnerships p join creators c on c.id = p.creator_id
    where p.id = new.partnership_id;

    insert into payments (
      workspace_id, settlement_id, source, beneficiary_type, beneficiary_name,
      amount_cents, currency, account_id, paid_at, method, reference, ledger_entry_id, created_by
    ) values (
      new.workspace_id, new.id, 'settlement', 'creator', coalesce(v_creator,'Creador'),
      greatest(new.creator_total_cents,0), new.currency, new.paid_account_id,
      coalesce(new.paid_at, now()), 'bank', 'settlement:' || new.id::text, v_entry, new.approved_by
    ) on conflict do nothing;
  end if;
  return new;
end $$;

drop trigger if exists payments_from_settlement on settlements;
create trigger payments_from_settlement after update on settlements
for each row execute function record_settlement_payment();

create or replace view payment_obligations
with (security_invoker = true) as
select
  p.id as obligation_id,
  p.workspace_id,
  'payable'::text as source,
  p.beneficiary_type,
  p.beneficiary_name,
  p.description,
  (p.amount_cents - p.paid_cents) as pending_cents,
  p.amount_cents,
  p.paid_cents,
  p.currency,
  p.due_date,
  p.status::text as status,
  null::uuid as settlement_id
from payables p
where p.status in ('pending','partial')
union all
select
  s.id,
  s.workspace_id,
  'settlement'::text,
  'creator'::text,
  c.name,
  'Participación del creador · ' || p.name,
  s.creator_total_cents,
  s.creator_total_cents,
  0::bigint,
  s.currency,
  s.period_end,
  'pending'::text,
  s.id
from settlements s
join partnerships p on p.id = s.partnership_id
join creators c on c.id = p.creator_id
where s.status = 'approved' and s.creator_total_cents > 0;

revoke all on payment_obligations from public, anon;
grant select on payment_obligations to authenticated;

-- ---------------------------------------------------------------------------
-- Safe deletion / archiving
-- ---------------------------------------------------------------------------
create or replace function safe_delete(p_workspace uuid, p_entity text, p_id uuid, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_reason text := coalesce(nullif(trim(coalesce(p_reason,'')), ''), 'Eliminación solicitada por el usuario');
  v_count integer;
  v_sale sales;
  v_expense expenses;
begin
  perform assert_operator(p_workspace);

  if p_entity = 'creator' then
    if exists (select 1 from partnerships where creator_id = p_id and workspace_id = p_workspace)
       or exists (select 1 from sales where creator_id = p_id and workspace_id = p_workspace) then
      update creators set status = 'ended' where id = p_id and workspace_id = p_workspace;
      return jsonb_build_object('action','archived','message','El creador tiene historial: se archivó y conservó la trazabilidad.');
    end if;
    delete from creators where id = p_id and workspace_id = p_workspace;
    return jsonb_build_object('action','deleted','message','Creador eliminado.');

  elsif p_entity = 'product' then
    if exists (select 1 from sales where product_id = p_id and workspace_id = p_workspace)
       or exists (select 1 from expenses where product_id = p_id and workspace_id = p_workspace)
       or exists (select 1 from settlement_lines l join settlements s on s.id = l.settlement_id
                  where l.product_id = p_id and s.workspace_id = p_workspace) then
      update products set status = 'retired' where id = p_id and workspace_id = p_workspace;
      return jsonb_build_object('action','archived','message','El producto tiene historial: se retiró y conservó la trazabilidad.');
    end if;
    delete from products where id = p_id and workspace_id = p_workspace;
    return jsonb_build_object('action','deleted','message','Producto eliminado.');

  elsif p_entity = 'partnership' then
    if exists (select 1 from sales where partnership_id = p_id and workspace_id = p_workspace)
       or exists (select 1 from settlements where partnership_id = p_id and workspace_id = p_workspace)
       or exists (select 1 from expenses where partnership_id = p_id and workspace_id = p_workspace) then
      update partnerships set status = 'ended', end_date = coalesce(end_date, current_date)
      where id = p_id and workspace_id = p_workspace;
      return jsonb_build_object('action','archived','message','La asociación tiene historial: se finalizó y conservó la trazabilidad.');
    end if;
    delete from partnerships where id = p_id and workspace_id = p_workspace;
    return jsonb_build_object('action','deleted','message','Asociación eliminada.');

  elsif p_entity = 'financial_account' then
    if exists (select 1 from ledger_entries where account_id = p_id and workspace_id = p_workspace) then
      update financial_accounts set is_active = false where id = p_id and workspace_id = p_workspace;
      return jsonb_build_object('action','archived','message','La cuenta tiene movimientos: se desactivó para no perder el histórico.');
    end if;
    delete from financial_accounts where id = p_id and workspace_id = p_workspace;
    return jsonb_build_object('action','deleted','message','Cuenta eliminada.');

  elsif p_entity = 'document' then
    if not exists (select 1 from documents where id = p_id and workspace_id = p_workspace) then
      raise exception 'Documento no encontrado.' using errcode = '22023';
    end if;
    if exists (select 1 from documents where id = p_id and workspace_id = p_workspace and status = 'draft') then
      delete from documents where id = p_id and workspace_id = p_workspace;
      return jsonb_build_object('action','deleted','message','Borrador eliminado.');
    end if;
    update documents set status = 'void', notes = coalesce(notes || E'\n', '') || 'Anulado: ' || v_reason
    where id = p_id and workspace_id = p_workspace;
    return jsonb_build_object('action','voided','message','El documento emitido se anuló y se conserva en el historial.');

  elsif p_entity = 'expense' then
    select * into v_expense from expenses where id = p_id and workspace_id = p_workspace for update;
    if not found then raise exception 'Gasto no encontrado.' using errcode = '22023'; end if;
    if v_expense.ledger_entry_id is not null then
      perform reverse_ledger_entry(v_expense.ledger_entry_id, v_reason);
      update expenses set voided_at = now(), void_reason = v_reason where id = p_id;
      return jsonb_build_object('action','voided','message','El gasto afectaba saldos: se reversó y se conserva el registro.');
    end if;
    delete from expenses where id = p_id and workspace_id = p_workspace;
    return jsonb_build_object('action','deleted','message','Gasto eliminado.');

  elsif p_entity = 'sale' then
    select * into v_sale from sales where id = p_id and workspace_id = p_workspace for update;
    if not found then raise exception 'Venta no encontrada.' using errcode = '22023'; end if;
    if v_sale.deleted_at is not null then
      return jsonb_build_object('action','already_voided','message','La venta ya estaba anulada.');
    end if;
    if exists (select 1 from ledger_entries where reference_type = 'sale' and reference_id = p_id) then
      update sales
      set status = 'canceled', refunded_at = coalesce(refunded_at, now()),
          deleted_at = now(), void_reason = v_reason
      where id = p_id;
      perform post_sale_ledger(p_id);
      return jsonb_build_object('action','voided','message','La venta tenía movimientos: se anuló y se reversó el libro.');
    end if;
    delete from sales where id = p_id and workspace_id = p_workspace;
    return jsonb_build_object('action','deleted','message','Venta eliminada.');

  elsif p_entity = 'portfolio_transaction' then
    return void_portfolio_transaction(p_id, v_reason);

  elsif p_entity = 'payable' then
    if exists (select 1 from payments where payable_id = p_id and status = 'posted') then
      raise exception 'La obligación tiene pagos registrados. Anula primero los pagos.' using errcode = '22023';
    end if;
    delete from payables where id = p_id and workspace_id = p_workspace;
    return jsonb_build_object('action','deleted','message','Obligación eliminada.');

  elsif p_entity = 'payment' then
    return void_payment(p_id, v_reason);
  end if;

  raise exception 'Entidad no soportada para eliminación segura: %', p_entity using errcode = '22023';
end $$;

-- ---------------------------------------------------------------------------
-- Per-workspace Hotmart connections (credentials encrypted at rest)
-- ---------------------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists private.app_secrets (
  key text primary key,
  value text not null,
  created_at timestamptz not null default now()
);
revoke all on private.app_secrets from public, anon, authenticated;

create table if not exists hotmart_connections (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  label text not null,
  client_id text not null,
  client_secret_cipher bytea not null,
  webhook_token_cipher bytea not null,
  status text not null default 'connected' check (status in ('connected','error','disabled')),
  last_sync_at timestamptz,
  last_error text,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, label)
);
create index if not exists hotmart_connections_workspace_idx on hotmart_connections (workspace_id);
alter table hotmart_connections enable row level security;
-- No direct policies: the UI uses list_hotmart_connections and save_hotmart_connection.

create or replace function private.get_or_create_key(p_key text) returns text
language plpgsql security definer set search_path = public, private as $$
declare v_value text;
begin
  select value into v_value from private.app_secrets where key = p_key;
  if v_value is null then
    v_value := encode(gen_random_bytes(32), 'hex');
    insert into private.app_secrets (key, value) values (p_key, v_value)
    on conflict (key) do update set value = private.app_secrets.value
    returning value into v_value;
  end if;
  return v_value;
end $$;
revoke all on function private.get_or_create_key(text) from public, anon, authenticated;

create or replace function save_hotmart_connection(
  p_workspace uuid, p_label text, p_client_id text, p_client_secret text,
  p_webhook_token text, p_id uuid default null
) returns uuid language plpgsql security definer set search_path = public, private as $$
declare
  v_key text;
  v_id uuid;
begin
  if not has_workspace_role(p_workspace, array['owner','admin']::workspace_role[]) then
    raise exception 'Solo propietarios y administradores pueden gestionar Hotmart.' using errcode = '42501';
  end if;
  if p_label is null or length(trim(p_label)) = 0 then
    raise exception 'El nombre de la conexión es obligatorio.' using errcode = '22023';
  end if;
  if p_client_id is null or p_client_secret is null or p_webhook_token is null
     or length(trim(p_client_id)) = 0 or length(trim(p_client_secret)) = 0 or length(trim(p_webhook_token)) = 0 then
    raise exception 'Client ID, Client Secret y token de webhook son obligatorios.' using errcode = '22023';
  end if;

  v_key := private.get_or_create_key('hotmart_encryption_key');

  if p_id is null then
    insert into hotmart_connections (
      workspace_id, label, client_id, client_secret_cipher, webhook_token_cipher, created_by
    ) values (
      p_workspace, trim(p_label), trim(p_client_id),
      pgp_sym_encrypt(trim(p_client_secret), v_key),
      pgp_sym_encrypt(trim(p_webhook_token), v_key), auth.uid()
    ) returning id into v_id;
  else
    update hotmart_connections
    set label = trim(p_label), client_id = trim(p_client_id),
        client_secret_cipher = pgp_sym_encrypt(trim(p_client_secret), v_key),
        webhook_token_cipher = pgp_sym_encrypt(trim(p_webhook_token), v_key),
        status = 'connected', last_error = null
    where id = p_id and workspace_id = p_workspace
    returning id into v_id;
    if v_id is null then raise exception 'Conexión Hotmart no encontrada.' using errcode = '22023'; end if;
  end if;
  return v_id;
end $$;

create or replace function list_hotmart_connections(p_workspace uuid)
returns table (
  id uuid, label text, client_id_masked text, status text,
  last_sync_at timestamptz, last_error text, created_at timestamptz
) language sql stable security definer set search_path = public as $$
  select c.id, c.label,
    case when length(c.client_id) > 8 then left(c.client_id, 4) || '••••' || right(c.client_id, 4) else '••••' end,
    c.status, c.last_sync_at, c.last_error, c.created_at
  from hotmart_connections c
  where c.workspace_id = p_workspace and is_workspace_member(p_workspace)
  order by c.created_at;
$$;

create or replace function delete_hotmart_connection(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_ws uuid;
begin
  select workspace_id into v_ws from hotmart_connections where id = p_id;
  if v_ws is null then raise exception 'Conexión no encontrada.' using errcode = '22023'; end if;
  if not has_workspace_role(v_ws, array['owner','admin']::workspace_role[]) then
    raise exception 'Solo propietarios y administradores pueden desconectar Hotmart.' using errcode = '42501';
  end if;
  delete from hotmart_connections where id = p_id;
end $$;

create or replace function get_hotmart_credentials(p_connection uuid)
returns table (
  id uuid, workspace_id uuid, label text, client_id text, client_secret text, webhook_token text
) language plpgsql security definer set search_path = public, private as $$
declare v_key text; v_conn hotmart_connections;
begin
  v_key := private.get_or_create_key('hotmart_encryption_key');
  select * into v_conn from hotmart_connections where hotmart_connections.id = p_connection;
  if not found then return; end if;
  return query select v_conn.id, v_conn.workspace_id, v_conn.label, v_conn.client_id,
    pgp_sym_decrypt(v_conn.client_secret_cipher, v_key),
    pgp_sym_decrypt(v_conn.webhook_token_cipher, v_key);
end $$;

create or replace function mark_hotmart_connection(
  p_connection uuid, p_status text, p_error text default null
) returns void language plpgsql security definer set search_path = public as $$
begin
  update hotmart_connections
  set status = p_status, last_error = p_error,
      last_sync_at = case when p_status = 'connected' then now() else last_sync_at end
  where id = p_connection;
end $$;

revoke all on function save_hotmart_connection(uuid,text,text,text,text,uuid) from public, anon;
revoke all on function list_hotmart_connections(uuid) from public, anon;
revoke all on function delete_hotmart_connection(uuid) from public, anon;
revoke all on function get_hotmart_credentials(uuid) from public, anon, authenticated;
revoke all on function mark_hotmart_connection(uuid,text,text) from public, anon, authenticated;
grant execute on function save_hotmart_connection(uuid,text,text,text,text,uuid) to authenticated;
grant execute on function list_hotmart_connections(uuid) to authenticated;
grant execute on function delete_hotmart_connection(uuid) to authenticated;
grant execute on function get_hotmart_credentials(uuid) to service_role;
grant execute on function mark_hotmart_connection(uuid,text,text) to service_role;

-- ---------------------------------------------------------------------------
-- AI assistant persistence and optional encrypted provider credential
-- ---------------------------------------------------------------------------
create table if not exists assistant_threads (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null default 'Nueva conversación',
  context text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists assistant_threads_user_idx on assistant_threads (workspace_id, user_id, updated_at desc);

create table if not exists assistant_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references assistant_threads (id) on delete cascade,
  workspace_id uuid not null references workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('user','assistant','system')),
  content text not null,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists assistant_messages_thread_idx on assistant_messages (thread_id, created_at);

create table if not exists assistant_actions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  thread_id uuid references assistant_threads (id) on delete cascade,
  action text not null,
  params jsonb not null default '{}'::jsonb,
  summary text not null,
  status text not null default 'pending' check (status in ('pending','executed','cancelled','failed')),
  result jsonb,
  created_at timestamptz not null default now(),
  executed_at timestamptz
);
create index if not exists assistant_actions_user_idx on assistant_actions (workspace_id, user_id, created_at desc);

alter table assistant_threads enable row level security;
alter table assistant_messages enable row level security;
alter table assistant_actions enable row level security;

drop policy if exists assistant_threads_own on assistant_threads;
create policy assistant_threads_own on assistant_threads for all to authenticated
using (user_id = auth.uid() and is_workspace_member(workspace_id))
with check (user_id = auth.uid() and is_workspace_member(workspace_id));
drop policy if exists assistant_messages_own on assistant_messages;
create policy assistant_messages_own on assistant_messages for all to authenticated
using (user_id = auth.uid() and is_workspace_member(workspace_id))
with check (user_id = auth.uid() and is_workspace_member(workspace_id));
drop policy if exists assistant_actions_own on assistant_actions;
create policy assistant_actions_own on assistant_actions for all to authenticated
using (user_id = auth.uid() and is_workspace_member(workspace_id))
with check (user_id = auth.uid() and is_workspace_member(workspace_id));

create table if not exists private.ai_credentials (
  workspace_id uuid primary key references workspaces (id) on delete cascade,
  provider text not null default 'openai',
  endpoint text not null default 'https://api.openai.com/v1',
  model text not null default 'gpt-4o-mini',
  api_key_cipher bytea not null,
  updated_by uuid references auth.users (id),
  updated_at timestamptz not null default now()
);
revoke all on private.ai_credentials from public, anon, authenticated;

create or replace function save_ai_credential(
  p_workspace uuid, p_provider text, p_endpoint text, p_model text, p_api_key text
) returns void language plpgsql security definer set search_path = public, private as $$
declare v_key text;
begin
  if not has_workspace_role(p_workspace, array['owner','admin']::workspace_role[]) then
    raise exception 'Solo propietarios y administradores pueden configurar el asistente.' using errcode = '42501';
  end if;
  v_key := private.get_or_create_key('ai_encryption_key');
  insert into private.ai_credentials (workspace_id, provider, endpoint, model, api_key_cipher, updated_by)
  values (
    p_workspace, coalesce(nullif(trim(p_provider),''),'openai'),
    coalesce(nullif(trim(p_endpoint),''),'https://api.openai.com/v1'),
    coalesce(nullif(trim(p_model),''),'gpt-4o-mini'),
    pgp_sym_encrypt(trim(p_api_key), v_key), auth.uid()
  )
  on conflict (workspace_id) do update
  set provider = excluded.provider, endpoint = excluded.endpoint, model = excluded.model,
      api_key_cipher = excluded.api_key_cipher, updated_by = auth.uid(), updated_at = now();
end $$;

create or replace function get_ai_status(p_workspace uuid)
returns table (configured boolean, provider text, endpoint text, model text, updated_at timestamptz)
language sql stable security definer set search_path = public, private as $$
  select exists(select 1 from private.ai_credentials where workspace_id = p_workspace),
         coalesce((select provider from private.ai_credentials where workspace_id = p_workspace),''),
         coalesce((select endpoint from private.ai_credentials where workspace_id = p_workspace),''),
         coalesce((select model from private.ai_credentials where workspace_id = p_workspace),''),
         (select updated_at from private.ai_credentials where workspace_id = p_workspace)
  where is_workspace_member(p_workspace);
$$;

create or replace function get_ai_credential(p_workspace uuid)
returns table (provider text, endpoint text, model text, api_key text)
language plpgsql security definer set search_path = public, private as $$
declare v_key text; v_row private.ai_credentials;
begin
  v_key := private.get_or_create_key('ai_encryption_key');
  select * into v_row from private.ai_credentials where workspace_id = p_workspace;
  if not found then return; end if;
  return query select v_row.provider, v_row.endpoint, v_row.model,
    pgp_sym_decrypt(v_row.api_key_cipher, v_key);
end $$;

revoke all on function save_ai_credential(uuid,text,text,text,text) from public, anon;
revoke all on function get_ai_status(uuid) from public, anon;
revoke all on function get_ai_credential(uuid) from public, anon, authenticated;
grant execute on function save_ai_credential(uuid,text,text,text,text) to authenticated;
grant execute on function get_ai_status(uuid) to authenticated;
grant execute on function get_ai_credential(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Per-workspace document numbering and branding
-- ---------------------------------------------------------------------------
create table if not exists document_sequences (
  workspace_id uuid not null references workspaces (id) on delete cascade,
  kind document_kind not null,
  next_number integer not null default 1,
  primary key (workspace_id, kind)
);
revoke all on document_sequences from public, anon, authenticated;

create or replace function set_document_number() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_num integer;
  v_prefix text;
begin
  if new.number is null then
    insert into document_sequences (workspace_id, kind, next_number)
    values (new.workspace_id, new.kind, 2)
    on conflict (workspace_id, kind) do update
      set next_number = document_sequences.next_number + 1
    returning next_number - 1 into v_num;

    select coalesce(nullif(trim(document_prefix),''),'IPO') into v_prefix
    from workspaces where id = new.workspace_id;

    new.number := upper(v_prefix) || '-' || upper(left(new.kind::text,3)) || '-' ||
      left(new.workspace_id::text, 4) || '-' || to_char(now(),'YYYY') || '-' || lpad(v_num::text, 5, '0');
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- FX metadata (market source) and status
-- ---------------------------------------------------------------------------
alter type fx_source add value if not exists 'market';

create or replace view fx_rate_status
with (security_invoker = true) as
select distinct on (workspace_id, base_currency, quote_currency)
  workspace_id, base_currency, quote_currency, rate, source, effective_date, created_at,
  (current_date - effective_date) as age_days
from fx_rates
order by workspace_id, base_currency, quote_currency, effective_date desc, created_at desc;

revoke all on fx_rate_status from public, anon;
grant select on fx_rate_status to authenticated;

-- ---------------------------------------------------------------------------
-- Membership administration with last-owner protection
-- ---------------------------------------------------------------------------
create or replace function update_member_role(p_workspace uuid, p_user uuid, p_role workspace_role)
returns void language plpgsql security definer set search_path = public as $$
declare v_current workspace_role;
begin
  if not has_workspace_role(p_workspace, array['owner','admin']::workspace_role[]) then
    raise exception 'No tienes permisos para cambiar roles.' using errcode = '42501';
  end if;
  select role into v_current from workspace_members where workspace_id = p_workspace and user_id = p_user;
  if v_current is null then raise exception 'Miembro no encontrado.' using errcode = '22023'; end if;
  if v_current = 'owner' and p_role <> 'owner'
     and (select count(*) from workspace_members where workspace_id = p_workspace and role = 'owner') <= 1 then
    raise exception 'El espacio debe conservar al menos un propietario.' using errcode = '22023';
  end if;
  update workspace_members set role = p_role where workspace_id = p_workspace and user_id = p_user;
end $$;

create or replace function remove_workspace_member(p_workspace uuid, p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_role workspace_role;
begin
  if not has_workspace_role(p_workspace, array['owner','admin']::workspace_role[]) then
    raise exception 'No tienes permisos para retirar miembros.' using errcode = '42501';
  end if;
  select role into v_role from workspace_members where workspace_id = p_workspace and user_id = p_user;
  if v_role is null then raise exception 'Miembro no encontrado.' using errcode = '22023'; end if;
  if v_role = 'owner' and (select count(*) from workspace_members where workspace_id = p_workspace and role = 'owner') <= 1 then
    raise exception 'No puedes retirar al último propietario.' using errcode = '22023';
  end if;
  delete from workspace_members where workspace_id = p_workspace and user_id = p_user;
end $$;

revoke all on function update_member_role(uuid,uuid,workspace_role) from public, anon;
revoke all on function remove_workspace_member(uuid,uuid) from public, anon;
grant execute on function update_member_role(uuid,uuid,workspace_role) to authenticated;
grant execute on function remove_workspace_member(uuid,uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Security event helper for client-side authentication events
-- ---------------------------------------------------------------------------
create or replace function log_security_event(p_workspace uuid, p_event text, p_details jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_workspace_member(p_workspace) then
    raise exception 'No perteneces a este espacio.' using errcode = '42501';
  end if;
  insert into security_events (workspace_id, actor_id, event, severity, details)
  values (p_workspace, auth.uid(), left(p_event, 80), 'info', p_details);
end $$;

revoke all on function log_security_event(uuid,text,jsonb) from public, anon;
grant execute on function log_security_event(uuid,text,jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Grants for new tables and views
-- ---------------------------------------------------------------------------
grant select, insert, update, delete on portfolios, portfolio_assets, portfolio_transactions,
  payables, payments, assistant_threads, assistant_messages, assistant_actions
  to authenticated;
grant select on authorized_emails to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- Financial writes are only through SECURITY DEFINER functions.
revoke insert, update, delete on portfolio_transactions from authenticated;
revoke insert, update, delete on payments from authenticated;

-- New public helpers must not be callable by anonymous users.
revoke all on function save_portfolio(uuid,text,char(3),text,uuid) from public, anon;
revoke all on function save_portfolio_asset(uuid,uuid,text,text,text,char(3),bigint,uuid) from public, anon;
revoke all on function register_portfolio_transaction(uuid,uuid,uuid,text,numeric,bigint,bigint,bigint,char(3),uuid,timestamptz,text,text) from public, anon;
revoke all on function update_portfolio_price(uuid,bigint,text,timestamptz) from public, anon;
revoke all on function void_portfolio_transaction(uuid,text) from public, anon;
revoke all on function create_payable(uuid,text,text,text,bigint,char(3),date,uuid,text) from public, anon;
revoke all on function pay_payable(uuid,uuid,bigint,text,timestamptz,text,text) from public, anon;
revoke all on function void_payment(uuid,text) from public, anon;
revoke all on function safe_delete(uuid,text,uuid,text) from public, anon;

grant execute on function save_portfolio(uuid,text,char(3),text,uuid) to authenticated;
grant execute on function save_portfolio_asset(uuid,uuid,text,text,text,char(3),bigint,uuid) to authenticated;
grant execute on function register_portfolio_transaction(uuid,uuid,uuid,text,numeric,bigint,bigint,bigint,char(3),uuid,timestamptz,text,text) to authenticated;
grant execute on function update_portfolio_price(uuid,bigint,text,timestamptz) to authenticated;
grant execute on function void_portfolio_transaction(uuid,text) to authenticated;
grant execute on function create_payable(uuid,text,text,text,bigint,char(3),date,uuid,text) to authenticated;
grant execute on function pay_payable(uuid,uuid,bigint,text,timestamptz,text,text) to authenticated;
grant execute on function void_payment(uuid,text) to authenticated;
grant execute on function safe_delete(uuid,text,uuid,text) to authenticated;

-- ---------------------------------------------------------------------------
-- Corrections that depend on the new schema
-- ---------------------------------------------------------------------------
create or replace function reassign_sale(p_sale uuid, p_product uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_sale sales;
  v_product products;
  v_partnership partnerships;
begin
  select * into v_sale from sales where id = p_sale for update;
  if not found then raise exception 'Venta no encontrada.' using errcode = '22023'; end if;
  perform assert_operator(v_sale.workspace_id);

  select * into v_product from products where id = p_product and workspace_id = v_sale.workspace_id;
  if not found then raise exception 'Producto no encontrado.' using errcode = '22023'; end if;

  v_partnership := null;
  if v_product.partnership_id is not null then
    select * into v_partnership from partnerships where id = v_product.partnership_id;
  end if;

  update sales
  set product_id = p_product,
      partnership_id = v_product.partnership_id,
      creator_id = v_partnership.creator_id,
      classification_status = 'classified',
      review_reason = null
  where id = p_sale;
end $$;

revoke all on function reassign_sale(uuid, uuid) from public, anon;
grant execute on function reassign_sale(uuid, uuid) to authenticated;

-- Allow a settlement to be paid again after its payment was voided. The old
-- guard only looked for the existence of a ledger row, including reversed ones.
create or replace function pay_settlement(
  p_id uuid, p_account uuid, p_reference text, p_paid_at timestamptz default now()
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_s settlements;
  v_p partnerships;
  v_account financial_accounts;
  v_entry uuid;
begin
  select * into v_s from settlements where id = p_id for update;
  if not found then raise exception 'Liquidación no encontrada.' using errcode = '22023'; end if;
  perform assert_operator(v_s.workspace_id);
  if v_s.status <> 'approved' then
    raise exception 'La liquidación debe estar aprobada antes de registrar el pago.' using errcode = '22023';
  end if;
  if exists (
    select 1 from ledger_entries e
    where e.reference_type = 'settlement' and e.reference_id = p_id
      and e.movement_type = 'settlement_payment'
      and not exists (select 1 from ledger_entries r where r.reverses_entry_id = e.id)
  ) then
    raise exception 'Esta liquidación ya tiene un pago activo registrado.' using errcode = '22023';
  end if;

  select * into v_account from financial_accounts where id = p_account and workspace_id = v_s.workspace_id;
  if not found then raise exception 'Cuenta de pago inválida.' using errcode = '22023'; end if;
  if v_account.currency <> v_s.currency then
    raise exception 'La cuenta de pago debe estar en %.', v_s.currency using errcode = '22023';
  end if;

  if v_s.creator_total_cents > 0 then
    v_entry := post_ledger_entry(
      v_s.workspace_id, p_account, 'outflow', 'settlement_payment', v_s.creator_total_cents, v_s.currency,
      null, 'Pago liquidación ' || to_char(v_s.period_start, 'YYYY-MM-DD') || ' a ' || to_char(v_s.period_end, 'YYYY-MM-DD'),
      'settlement', v_s.id, null, null, p_paid_at
    );
  end if;

  update settlements set
    status = 'paid', paid_at = p_paid_at, paid_account_id = p_account, payment_reference = p_reference
  where id = p_id;

  select * into v_p from partnerships where id = v_s.partnership_id;
  if not exists (
    select 1 from documents
    where workspace_id = v_s.workspace_id and entity_type = 'settlement'
      and entity_id = v_s.id and status <> 'void'
  ) then
    insert into documents (
      workspace_id, kind, entity_type, entity_id, counterparty_name, issue_date, status,
      currency, subtotal_cents, tax_cents, total_cents, notes, line_items, created_by
    ) values (
      v_s.workspace_id, 'settlement_receipt', 'settlement', v_s.id,
      (select name from creators where id = v_p.creator_id),
      p_paid_at::date, 'paid', v_s.currency, v_s.creator_total_cents, 0, v_s.creator_total_cents,
      'Comprobante de liquidación ' || v_p.name,
      jsonb_build_array(jsonb_build_object(
        'description', 'Participación del creador + reembolsos',
        'quantity', 1, 'unit_cents', v_s.creator_total_cents, 'total_cents', v_s.creator_total_cents
      )), auth.uid()
    );
  end if;

  return v_entry;
end $$;

revoke all on function pay_settlement(uuid, uuid, text, timestamptz) from public, anon;
grant execute on function pay_settlement(uuid, uuid, text, timestamptz) to authenticated;

-- ---------------------------------------------------------------------------
-- Refund-aware ledger and sale ingestion
-- ---------------------------------------------------------------------------
create or replace function post_sale_ledger(p_sale_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_sale sales;
  v_base char(3);
  v_rate numeric;
  v_account uuid;
  v_refunded bigint := 0;
  v_delta bigint := 0;
  v_fee_total bigint;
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

  -- A sale that was later partially or fully refunded still generated its
  -- original income and fees. Post them once, regardless of current status.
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

  -- Post only the increase over refunds already written to the ledger. This
  -- makes repeated webhook deliveries and cumulative reconciliations safe.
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

  -- Commission reversal is posted only for a full refund. Partial-refund
  -- payloads do not provide a verified commission amount, so inventing one
  -- would distort the ledger.
  v_fee_total := v_sale.fee_cents + v_sale.affiliate_cents;
  if coalesce(v_sale.refund_cents, 0) >= v_sale.gross_cents and v_fee_total > 0 then
    if not exists (
      select 1 from ledger_entries
      where reference_type = 'sale' and reference_id = v_sale.id
        and movement_type = 'platform_fee' and direction = 'inflow'
    ) then
      perform post_ledger_entry(v_sale.workspace_id, v_account, 'inflow', 'platform_fee', v_fee_total,
        v_sale.currency, v_rate, 'Devolución de comisiones ' || coalesce(v_sale.transaction_code, ''),
        'sale', v_sale.id, null, null, coalesce(v_sale.refunded_at, now()));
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
      case when p_status in ('partially_refunded','refunded','chargeback') then now() else null end,
      p_funding_status, p_raw,
      case when p_status in ('approved','partially_refunded','refunded','chargeback')
        then p_sale_date else null end
    ) returning id into v_id;
  else
    update sales set
      status = p_status,
      fee_cents = p_fee_cents,
      affiliate_cents = p_affiliate_cents,
      gross_cents = p_gross_cents,
      hotmart_funding_status = p_funding_status,
      raw = p_raw,
      refunded_at = case
        when p_status in ('partially_refunded','refunded','chargeback') and refunded_at is null then now()
        else refunded_at end,
      approved_at = case
        when p_status in ('approved','partially_refunded','refunded','chargeback') and approved_at is null
          then p_sale_date
        else approved_at end
    where id = v_id;
  end if;

  perform post_sale_ledger(v_id);
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- Partial refunds (full refunds are the sum of partial refunds)
-- ---------------------------------------------------------------------------
create or replace function register_sale_refund(
  p_sale uuid,
  p_amount_cents bigint,
  p_reason text default null,
  p_account uuid default null,
  p_refunded_at timestamptz default now()
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_sale sales;
  v_entry uuid;
  v_new bigint;
  v_account uuid := p_account;
begin
  select * into v_sale from sales where id = p_sale for update;
  if not found then raise exception 'Venta no encontrada.' using errcode = '22023'; end if;
  perform assert_operator(v_sale.workspace_id);
  if v_sale.deleted_at is not null then
    raise exception 'La venta está anulada.' using errcode = '22023';
  end if;
  if v_sale.status not in ('approved','partially_refunded','refunded') then
    raise exception 'Solo se pueden reembolsar ventas aprobadas.' using errcode = '22023';
  end if;
  v_new := coalesce(v_sale.refund_cents, 0) + p_amount_cents;
  if p_amount_cents is null or p_amount_cents <= 0 or v_new > v_sale.gross_cents then
    raise exception 'El reembolso debe ser mayor que cero y no superar el saldo reembolsable (%).',
      (v_sale.gross_cents - coalesce(v_sale.refund_cents, 0)) using errcode = '22023';
  end if;

  if v_account is null then
    v_account := ensure_account(v_sale.workspace_id, 'hotmart', v_sale.currency);
  end if;

  v_entry := post_ledger_entry(
    v_sale.workspace_id, v_account, 'outflow', 'refund', p_amount_cents,
    v_sale.currency, null,
    'Reembolso ' || case when v_new >= v_sale.gross_cents then 'total' else 'parcial' end ||
      ' ' || coalesce(v_sale.transaction_code, '') ||
      case when nullif(trim(coalesce(p_reason,'')), '') is null then '' else ': ' || p_reason end,
    'sale', v_sale.id, null, null, coalesce(p_refunded_at, now()), auth.uid()
  );

  update sales
  set refund_cents = v_new,
      refunded_at = coalesce(refunded_at, p_refunded_at, now()),
      status = case
        when v_new >= gross_cents then 'refunded'::sale_status
        when v_new > 0 then 'partially_refunded'::sale_status
        else status end
  where id = p_sale;

  return v_entry;
end $$;

revoke all on function register_sale_refund(uuid, bigint, text, uuid, timestamptz) from public, anon;
grant execute on function register_sale_refund(uuid, bigint, text, uuid, timestamptz) to authenticated;

-- Official cumulative reconciliation entry point. The amount is the total
-- verified refund to date, never an inference from the purchase total.
create or replace function record_partial_refund(p_sale uuid, p_refund_cents bigint)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_sale sales;
  v_delta bigint;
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
  v_delta := p_refund_cents - coalesce(v_sale.refund_cents, 0);
  if v_delta > 0 then
    perform register_sale_refund(
      p_sale, v_delta, 'Conciliación de reembolso parcial', null, now()
    );
  end if;
  update sales
  set raw = jsonb_set(coalesce(raw, '{}'::jsonb), '{ipo_refund_amount_cents}', to_jsonb(p_refund_cents::text), true)
  where id = p_sale;
end $$;

revoke all on function record_partial_refund(uuid, bigint) from public, anon;
grant execute on function record_partial_refund(uuid, bigint) to authenticated;

-- Keep status-based refunds consistent with partial refund history.
create or replace function update_sale_status(p_sale uuid, p_status sale_status)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_sale sales;
  v_remaining bigint;
begin
  select * into v_sale from sales where id = p_sale for update;
  if not found then raise exception 'Venta no encontrada.' using errcode = '22023'; end if;
  perform assert_operator(v_sale.workspace_id);

  if p_status in ('refunded','chargeback') then
    v_remaining := v_sale.gross_cents - coalesce(v_sale.refund_cents, 0);
    if v_remaining > 0 then
      perform register_sale_refund(
        p_sale, v_remaining,
        case when p_status = 'chargeback' then 'Contracargo total' else 'Reembolso total' end,
        null, now()
      );
    end if;
    update sales
    set status = p_status, refunded_at = coalesce(refunded_at, now())
    where id = p_sale;
    return;
  end if;

  update sales set
    status = p_status,
    approved_at = case
      when p_status in ('approved','partially_refunded') and approved_at is null then now()
      else approved_at end
  where id = p_sale;

  perform post_sale_ledger(p_sale);
end $$;

revoke all on function update_sale_status(uuid, sale_status) from public, anon;
grant execute on function update_sale_status(uuid, sale_status) to authenticated;

-- ---------------------------------------------------------------------------
-- Receipt attachments (private Supabase Storage bucket)
-- ---------------------------------------------------------------------------
create or replace function storage_workspace_id(object_name text)
returns uuid language sql immutable as $$
  select case
    when split_part(object_name, '/', 1) ~ '^[0-9a-fA-F-]{36}$'
      then split_part(object_name, '/', 1)::uuid
    else null
  end
$$;
revoke all on function storage_workspace_id(text) from public, anon;
grant execute on function storage_workspace_id(text) to authenticated;

do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    execute $sql$
      insert into storage.buckets (id, name, public)
      values ('receipts', 'receipts', false)
      on conflict (id) do nothing
    $sql$;

    execute $sql$drop policy if exists receipts_select on storage.objects$sql$;
    execute $sql$
      create policy receipts_select on storage.objects
      for select to authenticated
      using (bucket_id = 'receipts' and is_workspace_member(storage_workspace_id(name)))
    $sql$;

    execute $sql$drop policy if exists receipts_insert on storage.objects$sql$;
    execute $sql$
      create policy receipts_insert on storage.objects
      for insert to authenticated
      with check (
        bucket_id = 'receipts'
        and has_workspace_role(storage_workspace_id(name), array['owner','admin','operator']::workspace_role[])
      )
    $sql$;

    execute $sql$drop policy if exists receipts_update on storage.objects$sql$;
    execute $sql$
      create policy receipts_update on storage.objects
      for update to authenticated
      using (
        bucket_id = 'receipts'
        and has_workspace_role(storage_workspace_id(name), array['owner','admin','operator']::workspace_role[])
      )
      with check (
        bucket_id = 'receipts'
        and has_workspace_role(storage_workspace_id(name), array['owner','admin','operator']::workspace_role[])
      )
    $sql$;

    execute $sql$drop policy if exists receipts_delete on storage.objects$sql$;
    execute $sql$
      create policy receipts_delete on storage.objects
      for delete to authenticated
      using (
        bucket_id = 'receipts'
        and has_workspace_role(storage_workspace_id(name), array['owner','admin','operator']::workspace_role[])
      )
    $sql$;
  end if;
end $$;


-- ---------------------------------------------------------------------------
-- Refund-aware reporting overrides for databases upgraded from 1.1.x
-- ---------------------------------------------------------------------------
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
           s.approved_at, s.refunded_at, coalesce(s.refund_cents, 0) as refund_cents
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
    if r.refunded_at >= p_from and r.refunded_at < (p_to + 1) and r.refund_cents > 0 then
      v_refunds := v_refunds + convert_cents(p_workspace, r.refund_cents, r.currency, v_base, r.refunded_at::date);
      if r.refund_cents >= r.gross_cents then
        v_fees := v_fees - convert_cents(p_workspace, r.fees, r.currency, v_base, r.refunded_at::date);
      end if;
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
      select s.gross_cents, s.fee_cents + s.affiliate_cents as fees, s.currency,
             s.refunded_at, coalesce(s.refund_cents, 0) as refund_cents
      from sales s where s.workspace_id = p_workspace
        and s.refunded_at >= v_month and s.refunded_at < (v_month + interval '1 month')
    loop
      if r.refund_cents > 0 then
        m_net := m_net - convert_cents(
          p_workspace,
          r.refund_cents - case when r.refund_cents >= r.gross_cents then r.fees else 0 end,
          r.currency, v_base, r.refunded_at::date
        );
      end if;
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
      sum(convert_cents(p_workspace, s.net_cents - s.refund_cents, s.currency, v_base, s.approved_at::date))::bigint as net_cents,
      count(*)::int as sales_count
    from sales s join products p on p.id = s.product_id
    where s.workspace_id = p_workspace
      and s.status in ('approved','partially_refunded','refunded','chargeback')
      and s.approved_at >= p_from and s.approved_at < (p_to + 1)
    group by p.id, p.name
    order by sum(convert_cents(p_workspace, s.net_cents - s.refund_cents, s.currency, v_base, s.approved_at::date)) desc
    limit 5
  ) t;

  select coalesce(jsonb_agg(t), '[]'::jsonb) into v_partnerships from (
    select pa.id, pa.name, c.name as creator_name, pa.currency,
      coalesce(sum(case when s.status in ('approved','partially_refunded','refunded','chargeback')
        then convert_cents(p_workspace, s.net_cents - s.refund_cents, s.currency, pa.currency, s.approved_at::date)
        else 0 end), 0)::bigint as net_cents,
      count(s.id)::int as sales_count,
      pa.operator_share_bps, pa.creator_share_bps
    from partnerships pa
    join creators c on c.id = pa.creator_id
    left join sales s on s.partnership_id = pa.id and s.approved_at >= p_from and s.approved_at < (p_to + 1)
    where pa.workspace_id = p_workspace
    group by pa.id, pa.name, c.name, pa.currency, pa.operator_share_bps, pa.creator_share_bps
    order by coalesce(sum(case when s.status in ('approved','partially_refunded','refunded','chargeback')
      then convert_cents(p_workspace, s.net_cents - s.refund_cents, s.currency, pa.currency, s.approved_at::date)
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
        then convert_cents(v_p.workspace_id, s.refund_cents, s.currency, v_currency, s.refunded_at::date) end), 0)::bigint as refunds,
      coalesce(sum(case when s.approved_at >= p_from and s.approved_at < (p_to + 1)
        then convert_cents(v_p.workspace_id, s.fee_cents + s.affiliate_cents, s.currency, v_currency, s.approved_at::date) end), 0)::bigint as fees,
      coalesce(sum(case when s.refunded_at >= p_from and s.refunded_at < (p_to + 1)
        and s.refund_cents >= s.gross_cents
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

commit;


begin;

-- >>> 0013_audit_fixes.sql
-- ============================================================================
-- 0013 Audit fixes (2.0.2)
--
-- Correcciones de integridad detectadas en la auditoría 2.0.1:
--   * anulación/cancelación de ventas con reverso real del libro;
--   * ventas eliminadas que no reaparecen en una sincronización;
--   * pago de liquidaciones históricas;
--   * reembolsos parciales atribuidos por fecha real del asiento;
--   * idempotencia de la cola offline;
--   * auditoría de cartera, obligaciones y pagos;
--   * validación de referencias entre workspaces;
--   * confirmación atómica de acciones del asistente.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Refund events: one row per real refund ledger entry.
-- ---------------------------------------------------------------------------
create table if not exists sale_refund_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references workspaces (id) on delete cascade,
  sale_id uuid not null references sales (id) on delete cascade,
  amount_cents bigint not null check (amount_cents > 0),
  currency char(3) not null check (currency ~ '^[A-Z]{3}$'),
  occurred_at timestamptz not null,
  ledger_entry_id uuid references ledger_entries (id) on delete set null,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now()
);
create index if not exists sale_refund_events_workspace_idx
  on sale_refund_events (workspace_id, occurred_at);
create index if not exists sale_refund_events_sale_idx
  on sale_refund_events (sale_id, occurred_at);
create unique index if not exists sale_refund_events_ledger_unique
  on sale_refund_events (ledger_entry_id) where ledger_entry_id is not null;

alter table sale_refund_events enable row level security;
drop policy if exists sale_refund_events_select on sale_refund_events;
create policy sale_refund_events_select on sale_refund_events
  for select to authenticated using (is_workspace_member(workspace_id));
revoke all on sale_refund_events from public, anon;
grant select on sale_refund_events to authenticated;

create or replace function record_sale_refund_event() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into sale_refund_events (
    workspace_id, sale_id, amount_cents, currency, occurred_at, ledger_entry_id, created_by
  ) values (
    new.workspace_id, new.reference_id, new.amount_cents, new.currency,
    new.occurred_at, new.id, new.created_by
  )
  on conflict do nothing;
  return new;
end $$;

drop trigger if exists ledger_sale_refund_event on ledger_entries;
create trigger ledger_sale_refund_event
after insert on ledger_entries
for each row
when (new.movement_type = 'refund' and new.reference_type = 'sale' and new.reference_id is not null)
execute function record_sale_refund_event();

-- Backfill from the immutable ledger so existing databases keep their history.
insert into sale_refund_events (
  workspace_id, sale_id, amount_cents, currency, occurred_at, ledger_entry_id, created_by
)
select e.workspace_id, e.reference_id, e.amount_cents, e.currency,
       e.occurred_at, e.id, e.created_by
from ledger_entries e
where e.reference_type = 'sale'
  and e.movement_type = 'refund'
  and e.direction = 'outflow'
  and e.reference_id is not null
  and not exists (
    select 1 from sale_refund_events ev where ev.ledger_entry_id = e.id
  );

-- ---------------------------------------------------------------------------
-- Offline operation ledger (idempotency keys for retried client actions).
-- ---------------------------------------------------------------------------
create table if not exists offline_operations (
  workspace_id uuid not null references workspaces (id) on delete cascade,
  operation_id uuid not null,
  kind text not null check (kind in ('expense','movement')),
  entity_id uuid,
  created_at timestamptz not null default now(),
  primary key (workspace_id, operation_id)
);
revoke all on offline_operations from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Assistant actions: an atomic "executing" claim prevents double execution.
-- ---------------------------------------------------------------------------
alter table assistant_actions
  drop constraint if exists assistant_actions_status_check;
alter table assistant_actions
  add constraint assistant_actions_status_check
  check (status in ('pending','executing','executed','cancelled','failed'));

-- A settlement may be paid again after its previous payment was reversed.
-- pay_settlement serializes on the settlement row, so the active-payment
-- guard below is sufficient and this old unconditional index is incorrect.
drop index if exists ledger_settlement_payment_unique;

-- ---------------------------------------------------------------------------
-- Sale reversal helper.
-- ---------------------------------------------------------------------------
create or replace function reverse_sale_ledger(p_sale uuid, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  r record;
begin
  for r in
    select e.id
    from ledger_entries e
    where e.reference_type = 'sale'
      and e.reference_id = p_sale
      and e.movement_type in ('sale_income','platform_fee','affiliate_fee')
      and e.reverses_entry_id is null
      and not exists (
        select 1 from ledger_entries rv where rv.reverses_entry_id = e.id
      )
  loop
    perform reverse_ledger_entry(
      r.id,
      coalesce(nullif(trim(coalesce(p_reason,'')), ''), 'Anulación de venta')
    );
  end loop;
end $$;
revoke all on function reverse_sale_ledger(uuid,text) from public, anon, authenticated;

-- Repair historical rows created by the previous cancellation code. Any
-- canceled or deleted sale with active income/fee entries is reversed once.
do $$
declare
  r record;
begin
  for r in
    select distinct s.id
    from sales s
    join ledger_entries e
      on e.reference_type = 'sale' and e.reference_id = s.id
    where (s.status = 'canceled' or s.deleted_at is not null)
      and e.movement_type in ('sale_income','platform_fee','affiliate_fee')
      and e.reverses_entry_id is null
      and not exists (select 1 from ledger_entries rv where rv.reverses_entry_id = e.id)
  loop
    perform reverse_sale_ledger(r.id, 'Remediación 2.0.2: venta cancelada o eliminada');
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Sale status changes: cancellation reverses the ledger and cannot be
-- silently reactivated.
-- ---------------------------------------------------------------------------
create or replace function update_sale_status(p_sale uuid, p_status sale_status)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_sale sales;
  v_remaining bigint;
begin
  select * into v_sale from sales where id = p_sale for update;
  if not found then raise exception 'Venta no encontrada.' using errcode = '22023'; end if;
  perform assert_operator(v_sale.workspace_id);

  if v_sale.deleted_at is not null then
    raise exception 'La venta está anulada y no se puede reactivar.' using errcode = '22023';
  end if;

  if p_status = 'canceled' then
    if v_sale.status <> 'canceled' then
      perform reverse_sale_ledger(p_sale, 'Cancelación de venta');
    end if;
    update sales
    set status = 'canceled', refunded_at = coalesce(refunded_at, now())
    where id = p_sale;
    return;
  end if;

  if v_sale.status = 'canceled' then
    raise exception 'Una venta cancelada no se puede reactivar; registra una venta nueva.' using errcode = '22023';
  end if;

  if p_status in ('refunded','chargeback') then
    v_remaining := v_sale.gross_cents - coalesce(v_sale.refund_cents, 0);
    if v_remaining > 0 then
      perform register_sale_refund(
        p_sale, v_remaining,
        case when p_status = 'chargeback' then 'Contracargo total' else 'Reembolso total' end,
        null, now()
      );
    end if;
    update sales
    set status = p_status, refunded_at = coalesce(refunded_at, now())
    where id = p_sale;
    return;
  end if;

  update sales set
    status = p_status,
    approved_at = case
      when p_status in ('approved','partially_refunded') and approved_at is null then now()
      else approved_at end
  where id = p_sale;

  perform post_sale_ledger(p_sale);
end $$;

-- ---------------------------------------------------------------------------
-- Sale ingestion: cancellation reverses; deleted/canceled rows are tombstones
-- for automatic sync and are never resurrected.
-- ---------------------------------------------------------------------------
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
  v_existing sales;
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
    select * into v_existing from sales
    where workspace_id = p_workspace and source = p_source and external_id = p_external_id
    for update;
    if found then
      v_id := v_existing.id;

      -- A deleted sale is a tombstone: keep the external id but never
      -- resurrect it from a webhook or historical sync.
      if v_existing.deleted_at is not null then
        return v_id;
      end if;

      -- Automatic sync must not turn a canceled sale back into revenue.
      if v_existing.status = 'canceled' and p_status <> 'canceled' then
        return v_id;
      end if;

      if p_status = 'canceled' then
        if v_existing.status <> 'canceled' then
          perform reverse_sale_ledger(v_id, 'Cancelación Hotmart');
        end if;
        update sales
        set status = 'canceled',
            raw = p_raw,
            hotmart_funding_status = p_funding_status,
            refunded_at = coalesce(refunded_at, now())
        where id = v_id;
        return v_id;
      end if;
    end if;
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
      case when p_status in ('partially_refunded','refunded','chargeback') then now() else null end,
      p_funding_status, p_raw,
      case when p_status in ('approved','partially_refunded','refunded','chargeback')
        then p_sale_date else null end
    ) returning id into v_id;
  else
    update sales set
      status = p_status,
      fee_cents = p_fee_cents,
      affiliate_cents = p_affiliate_cents,
      gross_cents = p_gross_cents,
      hotmart_funding_status = p_funding_status,
      raw = p_raw,
      refunded_at = case
        when p_status in ('partially_refunded','refunded','chargeback') and refunded_at is null then now()
        else refunded_at end,
      approved_at = case
        when p_status in ('approved','partially_refunded','refunded','chargeback') and approved_at is null
          then p_sale_date
        else approved_at end
    where id = v_id;
  end if;

  perform post_sale_ledger(v_id);
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- Safe deletion: a sale is always kept as a tombstone when it has an external
-- reference or financial movements. The ledger is reversed before hiding it.
-- ---------------------------------------------------------------------------
create or replace function safe_delete(p_workspace uuid, p_entity text, p_id uuid, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_reason text := coalesce(nullif(trim(coalesce(p_reason,'')), ''), 'Eliminación solicitada por el usuario');
  v_count integer;
  v_sale sales;
  v_expense expenses;
begin
  perform assert_operator(p_workspace);

  if p_entity = 'creator' then
    if exists (select 1 from partnerships where creator_id = p_id and workspace_id = p_workspace)
       or exists (select 1 from sales where creator_id = p_id and workspace_id = p_workspace) then
      update creators set status = 'ended' where id = p_id and workspace_id = p_workspace;
      return jsonb_build_object('action','archived','message','El creador tiene historial: se archivó y conservó la trazabilidad.');
    end if;
    delete from creators where id = p_id and workspace_id = p_workspace;
    return jsonb_build_object('action','deleted','message','Creador eliminado.');

  elsif p_entity = 'product' then
    if exists (select 1 from sales where product_id = p_id and workspace_id = p_workspace)
       or exists (select 1 from expenses where product_id = p_id and workspace_id = p_workspace)
       or exists (select 1 from settlement_lines l join settlements s on s.id = l.settlement_id
                  where l.product_id = p_id and s.workspace_id = p_workspace) then
      update products set status = 'retired' where id = p_id and workspace_id = p_workspace;
      return jsonb_build_object('action','archived','message','El producto tiene historial: se retiró y conservó la trazabilidad.');
    end if;
    delete from products where id = p_id and workspace_id = p_workspace;
    return jsonb_build_object('action','deleted','message','Producto eliminado.');

  elsif p_entity = 'partnership' then
    if exists (select 1 from sales where partnership_id = p_id and workspace_id = p_workspace)
       or exists (select 1 from settlements where partnership_id = p_id and workspace_id = p_workspace)
       or exists (select 1 from expenses where partnership_id = p_id and workspace_id = p_workspace) then
      update partnerships set status = 'ended', end_date = coalesce(end_date, current_date)
      where id = p_id and workspace_id = p_workspace;
      return jsonb_build_object('action','archived','message','La asociación tiene historial: se finalizó y conservó la trazabilidad.');
    end if;
    delete from partnerships where id = p_id and workspace_id = p_workspace;
    return jsonb_build_object('action','deleted','message','Asociación eliminada.');

  elsif p_entity = 'financial_account' then
    if exists (select 1 from ledger_entries where account_id = p_id and workspace_id = p_workspace) then
      update financial_accounts set is_active = false where id = p_id and workspace_id = p_workspace;
      return jsonb_build_object('action','archived','message','La cuenta tiene movimientos: se desactivó para no perder el histórico.');
    end if;
    delete from financial_accounts where id = p_id and workspace_id = p_workspace;
    return jsonb_build_object('action','deleted','message','Cuenta eliminada.');

  elsif p_entity = 'document' then
    if not exists (select 1 from documents where id = p_id and workspace_id = p_workspace) then
      raise exception 'Documento no encontrado.' using errcode = '22023';
    end if;
    if exists (select 1 from documents where id = p_id and workspace_id = p_workspace and status = 'draft') then
      delete from documents where id = p_id and workspace_id = p_workspace;
      return jsonb_build_object('action','deleted','message','Borrador eliminado.');
    end if;
    update documents set status = 'void', notes = coalesce(notes || E'\n', '') || 'Anulado: ' || v_reason
    where id = p_id and workspace_id = p_workspace;
    return jsonb_build_object('action','voided','message','El documento emitido se anuló y se conserva en el historial.');

  elsif p_entity = 'expense' then
    select * into v_expense from expenses where id = p_id and workspace_id = p_workspace for update;
    if not found then raise exception 'Gasto no encontrado.' using errcode = '22023'; end if;
    if v_expense.ledger_entry_id is not null then
      perform reverse_ledger_entry(v_expense.ledger_entry_id, v_reason);
      update expenses set voided_at = now(), void_reason = v_reason where id = p_id;
      return jsonb_build_object('action','voided','message','El gasto afectaba saldos: se reversó y se conserva el registro.');
    end if;
    delete from expenses where id = p_id and workspace_id = p_workspace;
    return jsonb_build_object('action','deleted','message','Gasto eliminado.');

  elsif p_entity = 'sale' then
    select * into v_sale from sales where id = p_id and workspace_id = p_workspace for update;
    if not found then raise exception 'Venta no encontrada.' using errcode = '22023'; end if;
    if v_sale.deleted_at is not null then
      return jsonb_build_object('action','already_voided','message','La venta ya estaba anulada.');
    end if;

    -- Only a manual sale without an external reference and without any
    -- financial movement can be physically deleted.
    if v_sale.external_id is null
       and not exists (select 1 from ledger_entries where reference_type = 'sale' and reference_id = p_id) then
      delete from sales where id = p_id and workspace_id = p_workspace;
      return jsonb_build_object('action','deleted','message','Venta eliminada.');
    end if;

    perform reverse_sale_ledger(p_id, v_reason);
    update sales
    set status = 'canceled',
        refunded_at = coalesce(refunded_at, now()),
        deleted_at = now(),
        void_reason = v_reason
    where id = p_id;
    return jsonb_build_object('action','voided','message','La venta se anuló, el libro se reversó y la referencia externa se conservó.');

  elsif p_entity = 'portfolio_transaction' then
    return void_portfolio_transaction(p_id, v_reason);

  elsif p_entity = 'payable' then
    if exists (select 1 from payments where payable_id = p_id and status = 'posted') then
      raise exception 'La obligación tiene pagos registrados. Anula primero los pagos.' using errcode = '22023';
    end if;
    delete from payables where id = p_id and workspace_id = p_workspace;
    return jsonb_build_object('action','deleted','message','Obligación eliminada.');

  elsif p_entity = 'payment' then
    return void_payment(p_id, v_reason);
  end if;

  raise exception 'Entidad no soportada para eliminación segura: %', p_entity using errcode = '22023';
end $$;

-- ---------------------------------------------------------------------------
-- Settlement payment trigger: enum-safe comparison and no zero-value payments.
-- ---------------------------------------------------------------------------
create or replace function record_settlement_payment() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_entry uuid;
  v_creator text;
begin
  if new.status = 'paid'
     and old.status is distinct from 'paid'
     and coalesce(new.creator_total_cents, 0) > 0 then
    select e.id into v_entry from ledger_entries e
    where e.reference_type = 'settlement' and e.reference_id = new.id
      and e.movement_type = 'settlement_payment'
    order by e.created_at desc limit 1;

    select c.name into v_creator
    from partnerships p join creators c on c.id = p.creator_id
    where p.id = new.partnership_id;

    insert into payments (
      workspace_id, settlement_id, source, beneficiary_type, beneficiary_name,
      amount_cents, currency, account_id, paid_at, method, reference, ledger_entry_id, created_by
    ) values (
      new.workspace_id, new.id, 'settlement', 'creator', coalesce(v_creator,'Creador'),
      new.creator_total_cents, new.currency, new.paid_account_id,
      coalesce(new.paid_at, now()), 'bank', 'settlement:' || new.id::text, v_entry, new.approved_by
    ) on conflict do nothing;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Workspace reference validation for manual expenses and payables.
-- ---------------------------------------------------------------------------
drop function if exists create_expense(uuid, text, bigint, character(3), expense_kind, uuid, uuid, uuid, uuid, paid_by, boolean, timestamptz, text);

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
  p_receipt_path text default null,
  p_operation_id uuid default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_existing uuid;
  v_account uuid;
  v_entry uuid;
  v_rate numeric;
  v_base char(3);
begin
  perform assert_operator(p_workspace);
  if p_amount_cents <= 0 then raise exception 'El monto debe ser mayor que cero.' using errcode = '22023'; end if;

  if p_account_id is not null and not exists (
    select 1 from financial_accounts where id = p_account_id and workspace_id = p_workspace
  ) then
    raise exception 'La cuenta no pertenece a este espacio de trabajo.' using errcode = '22023';
  end if;
  if p_partnership_id is not null and not exists (
    select 1 from partnerships where id = p_partnership_id and workspace_id = p_workspace
  ) then
    raise exception 'La asociación no pertenece a este espacio de trabajo.' using errcode = '22023';
  end if;
  if p_product_id is not null and not exists (
    select 1 from products where id = p_product_id and workspace_id = p_workspace
  ) then
    raise exception 'El producto no pertenece a este espacio de trabajo.' using errcode = '22023';
  end if;
  if p_category_id is not null and not exists (
    select 1 from expense_categories where id = p_category_id and workspace_id = p_workspace
  ) then
    raise exception 'La categoría no pertenece a este espacio de trabajo.' using errcode = '22023';
  end if;

  if p_operation_id is not null then
    insert into offline_operations (workspace_id, operation_id, kind)
    values (p_workspace, p_operation_id, 'expense')
    on conflict (workspace_id, operation_id)
      do update set kind = offline_operations.kind
    returning entity_id into v_existing;
    if v_existing is not null then
      return v_existing;
    end if;
  end if;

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

  if p_operation_id is not null then
    update offline_operations set entity_id = v_id
    where workspace_id = p_workspace and operation_id = p_operation_id;
  end if;

  return v_id;
end $$;

drop function if exists register_movement(uuid, uuid, movement_direction, movement_type, bigint, text, uuid, timestamptz);

create or replace function register_movement(
  p_workspace uuid,
  p_account_id uuid,
  p_direction movement_direction,
  p_movement_type movement_type,
  p_amount_cents bigint,
  p_description text,
  p_category_id uuid default null,
  p_occurred_at timestamptz default now(),
  p_operation_id uuid default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_currency char(3);
  v_existing uuid;
  v_entry uuid;
begin
  perform assert_operator(p_workspace);
  select currency into v_currency from financial_accounts where id = p_account_id and workspace_id = p_workspace;
  if v_currency is null then raise exception 'Cuenta inválida.' using errcode = '22023'; end if;

  if p_operation_id is not null then
    insert into offline_operations (workspace_id, operation_id, kind)
    values (p_workspace, p_operation_id, 'movement')
    on conflict (workspace_id, operation_id)
      do update set kind = offline_operations.kind
    returning entity_id into v_existing;
    if v_existing is not null then
      return v_existing;
    end if;
  end if;

  v_entry := post_ledger_entry(p_workspace, p_account_id, p_direction, p_movement_type, p_amount_cents,
    v_currency, null, p_description, null, null, p_category_id, null, p_occurred_at);

  if p_operation_id is not null then
    update offline_operations set entity_id = v_entry
    where workspace_id = p_workspace and operation_id = p_operation_id;
  end if;

  return v_entry;
end $$;

create or replace function create_payable(
  p_workspace uuid, p_beneficiary_type text, p_beneficiary_name text, p_description text,
  p_amount_cents bigint, p_currency char(3), p_due_date date default null,
  p_creator_id uuid default null, p_notes text default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  perform assert_operator(p_workspace);
  if p_beneficiary_type not in ('creator','supplier','third_party') then
    raise exception 'Tipo de beneficiario inválido.' using errcode = '22023';
  end if;
  if p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'El monto debe ser mayor que cero.' using errcode = '22023';
  end if;
  if p_creator_id is not null and not exists (
    select 1 from creators where id = p_creator_id and workspace_id = p_workspace
  ) then
    raise exception 'El creador no pertenece a este espacio de trabajo.' using errcode = '22023';
  end if;
  insert into payables (
    workspace_id, beneficiary_type, beneficiary_name, creator_id, description,
    amount_cents, currency, due_date, notes, created_by
  ) values (
    p_workspace, p_beneficiary_type, trim(p_beneficiary_name), p_creator_id, trim(p_description),
    p_amount_cents, p_currency, p_due_date, nullif(trim(coalesce(p_notes,'')), ''), auth.uid()
  ) returning id into v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- Grants for the new/replaced public RPCs.
-- ---------------------------------------------------------------------------
revoke all on function create_expense(uuid,text,bigint,character(3),expense_kind,uuid,uuid,uuid,uuid,paid_by,boolean,timestamptz,text,uuid) from public, anon;
grant execute on function create_expense(uuid,text,bigint,character(3),expense_kind,uuid,uuid,uuid,uuid,paid_by,boolean,timestamptz,text,uuid) to authenticated;
revoke all on function register_movement(uuid,uuid,movement_direction,movement_type,bigint,text,uuid,timestamptz,uuid) from public, anon;
grant execute on function register_movement(uuid,uuid,movement_direction,movement_type,bigint,text,uuid,timestamptz,uuid) to authenticated;
grant execute on function create_payable(uuid,text,text,text,bigint,character(3),date,uuid,text) to authenticated;

-- These modules are mutated only through validated SECURITY DEFINER RPCs.
revoke insert, update, delete on portfolios, portfolio_assets, payables from authenticated;

-- ---------------------------------------------------------------------------
-- Explicit audit for the new financial modules.
-- ---------------------------------------------------------------------------
drop trigger if exists a_portfolios on portfolios;
create trigger a_portfolios after insert or update or delete on portfolios
for each row execute function audit_row_change();
drop trigger if exists a_portfolio_assets on portfolio_assets;
create trigger a_portfolio_assets after insert or update or delete on portfolio_assets
for each row execute function audit_row_change();
drop trigger if exists a_portfolio_transactions on portfolio_transactions;
create trigger a_portfolio_transactions after insert or update or delete on portfolio_transactions
for each row execute function audit_row_change();
drop trigger if exists a_payables on payables;
create trigger a_payables after insert or update or delete on payables
for each row execute function audit_row_change();
drop trigger if exists a_payments on payments;
create trigger a_payments after insert or update or delete on payments
for each row execute function audit_row_change();

-- ---------------------------------------------------------------------------
-- Reporting: exact refund attribution from ledger-backed events.
-- ---------------------------------------------------------------------------
create or replace function dashboard_summary(p_workspace uuid, p_from date, p_to date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_base char(3);
  v_gross bigint := 0;
  v_refunds bigint := 0;
  v_fees bigint := 0;
  v_fee_reversals bigint := 0;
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
  m_fees bigint;
  m_refunds bigint;
  m_fee_reversals bigint;
  m_net bigint;
  m_exp bigint;
  v_rate numeric;
  v_review_count int;
  v_pending_count int;
  v_payables_pending int;
  v_sync_failures int;
  v_unreconciled int;
  v_canceled_active int;
  v_missing_rates text;
begin
  perform assert_member(p_workspace);
  v_base := ws_base_currency(p_workspace);

  -- Gross and platform fees are attributed to the approval date.
  for r in
    select s.gross_cents, s.fee_cents + s.affiliate_cents as fees, s.currency, s.approved_at
    from sales s
    where s.workspace_id = p_workspace
      and s.status <> 'canceled'
      and s.deleted_at is null
      and s.approved_at >= p_from
      and s.approved_at < (p_to + 1)
  loop
    v_gross := v_gross + convert_cents(p_workspace, r.gross_cents, r.currency, v_base, r.approved_at::date);
    v_fees := v_fees + convert_cents(p_workspace, r.fees, r.currency, v_base, r.approved_at::date);
    v_sales_count := v_sales_count + 1;
  end loop;

  -- Refunds are attributed to the exact date of their ledger entry.
  for r in
    select ev.amount_cents, ev.currency, ev.occurred_at
    from sale_refund_events ev
    join sales s on s.id = ev.sale_id
    where ev.workspace_id = p_workspace
      and s.status <> 'canceled'
      and s.deleted_at is null
      and ev.occurred_at >= p_from
      and ev.occurred_at < (p_to + 1)
  loop
    v_refunds := v_refunds + convert_cents(p_workspace, r.amount_cents, r.currency, v_base, r.occurred_at::date);
  end loop;

  -- A full refund posts an inflow that returns the platform fee.
  for r in
    select e.amount_cents, e.currency, e.occurred_at
    from ledger_entries e
    join sales s on s.id = e.reference_id
    where e.workspace_id = p_workspace
      and e.reference_type = 'sale'
      and e.movement_type = 'platform_fee'
      and e.direction = 'inflow'
      and s.deleted_at is null
      and e.occurred_at >= p_from
      and e.occurred_at < (p_to + 1)
  loop
    v_fee_reversals := v_fee_reversals + convert_cents(p_workspace, r.amount_cents, r.currency, v_base, r.occurred_at::date);
  end loop;

  v_fees := v_fees - v_fee_reversals;
  v_net := v_gross - v_refunds - v_fees;

  for r in
    select e.kind, e.amount_cents, e.currency, e.incurred_at, c.name as category_name
    from expenses e left join expense_categories c on c.id = e.category_id
    where e.workspace_id = p_workspace and e.incurred_at >= p_from and e.incurred_at < (p_to + 1)
      and e.voided_at is null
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
    select s.currency, sum(s.creator_total_cents)::numeric as amount
    from settlements s
    where s.workspace_id = p_workspace and s.status = 'approved'
    group by s.currency
  loop
    v_pending_settlements := v_pending_settlements +
      convert_cents(p_workspace, round(r.amount)::bigint, r.currency, v_base, current_date);
  end loop;

  for v_month in
    select generate_series(date_trunc('month', p_from)::date, date_trunc('month', p_to)::date, interval '1 month')::date
  loop
    m_gross := 0; m_fees := 0; m_refunds := 0; m_fee_reversals := 0; m_net := 0; m_exp := 0;

    for r in
      select s.gross_cents, s.fee_cents + s.affiliate_cents as fees, s.currency, s.approved_at
      from sales s
      where s.workspace_id = p_workspace
        and s.status <> 'canceled'
        and s.deleted_at is null
        and s.approved_at >= v_month
        and s.approved_at < (v_month + interval '1 month')
    loop
      m_gross := m_gross + convert_cents(p_workspace, r.gross_cents, r.currency, v_base, r.approved_at::date);
      m_fees := m_fees + convert_cents(p_workspace, r.fees, r.currency, v_base, r.approved_at::date);
    end loop;

    for r in
      select ev.amount_cents, ev.currency, ev.occurred_at
      from sale_refund_events ev
      join sales s on s.id = ev.sale_id
      where ev.workspace_id = p_workspace
        and s.status <> 'canceled'
        and s.deleted_at is null
        and ev.occurred_at >= v_month
        and ev.occurred_at < (v_month + interval '1 month')
    loop
      m_refunds := m_refunds + convert_cents(p_workspace, r.amount_cents, r.currency, v_base, r.occurred_at::date);
    end loop;

    for r in
      select e.amount_cents, e.currency, e.occurred_at
      from ledger_entries e
      join sales s on s.id = e.reference_id
      where e.workspace_id = p_workspace
        and e.reference_type = 'sale'
        and e.movement_type = 'platform_fee'
        and e.direction = 'inflow'
        and s.deleted_at is null
        and e.occurred_at >= v_month
        and e.occurred_at < (v_month + interval '1 month')
    loop
      m_fee_reversals := m_fee_reversals + convert_cents(p_workspace, r.amount_cents, r.currency, v_base, r.occurred_at::date);
    end loop;

    for r in
      select e.amount_cents, e.currency, e.incurred_at
      from expenses e
      where e.workspace_id = p_workspace and e.kind = 'expense' and e.voided_at is null
        and e.incurred_at >= v_month and e.incurred_at < (v_month + interval '1 month')
    loop
      m_exp := m_exp + convert_cents(p_workspace, r.amount_cents, r.currency, v_base, r.incurred_at::date);
    end loop;

    for r in
      select e.amount_cents, e.currency, e.occurred_at
      from ledger_entries e
      join expense_categories c on c.id = e.category_id
      where e.workspace_id = p_workspace and e.direction = 'inflow' and c.kind = 'income'
        and e.occurred_at >= v_month and e.occurred_at < (v_month + interval '1 month')
    loop
      m_net := m_net + convert_cents(p_workspace, r.amount_cents, r.currency, v_base, r.occurred_at::date);
    end loop;

    m_net := m_gross - m_refunds - m_fees + m_fee_reversals + m_net;
    v_monthly := v_monthly || jsonb_build_array(jsonb_build_object(
      'month', to_char(v_month, 'YYYY-MM'), 'gross_cents', m_gross,
      'net_cents', m_net, 'expenses_cents', m_exp, 'profit_cents', m_net - m_exp
    ));
  end loop;

  select coalesce(jsonb_agg(t), '[]'::jsonb) into v_top_products from (
    select p.id, p.name,
      sum(convert_cents(
        p_workspace,
        s.net_cents
          - coalesce((
              select sum(ev.amount_cents)::bigint
              from sale_refund_events ev
              where ev.sale_id = s.id
                and ev.occurred_at >= p_from
                and ev.occurred_at < (p_to + 1)
            ), 0)
          + coalesce((
              select sum(e.amount_cents)::bigint
              from ledger_entries e
              where e.reference_type = 'sale'
                and e.reference_id = s.id
                and e.movement_type = 'platform_fee'
                and e.direction = 'inflow'
                and e.occurred_at >= p_from
                and e.occurred_at < (p_to + 1)
            ), 0),
        s.currency, v_base, s.approved_at::date
      ))::bigint as net_cents,
      count(*)::int as sales_count
    from sales s join products p on p.id = s.product_id
    where s.workspace_id = p_workspace
      and s.status in ('approved','partially_refunded','refunded','chargeback')
      and s.deleted_at is null
      and s.approved_at >= p_from and s.approved_at < (p_to + 1)
    group by p.id, p.name
    order by sum(convert_cents(
      p_workspace,
      s.net_cents
        - coalesce((
            select sum(ev.amount_cents)::bigint
            from sale_refund_events ev
            where ev.sale_id = s.id
              and ev.occurred_at >= p_from
              and ev.occurred_at < (p_to + 1)
          ), 0)
        + coalesce((
            select sum(e.amount_cents)::bigint
            from ledger_entries e
            where e.reference_type = 'sale'
              and e.reference_id = s.id
              and e.movement_type = 'platform_fee'
              and e.direction = 'inflow'
              and e.occurred_at >= p_from
              and e.occurred_at < (p_to + 1)
          ), 0),
      s.currency, v_base, s.approved_at::date
    )) desc
    limit 5
  ) t;

  select coalesce(jsonb_agg(t), '[]'::jsonb) into v_partnerships from (
    select pa.id, pa.name, c.name as creator_name, pa.currency,
      coalesce(sum(case when s.status in ('approved','partially_refunded','refunded','chargeback')
        then convert_cents(
          p_workspace,
          s.net_cents
            - coalesce((
                select sum(ev.amount_cents)::bigint
                from sale_refund_events ev
                where ev.sale_id = s.id
                  and ev.occurred_at >= p_from
                  and ev.occurred_at < (p_to + 1)
              ), 0)
            + coalesce((
                select sum(e.amount_cents)::bigint
                from ledger_entries e
                where e.reference_type = 'sale'
                  and e.reference_id = s.id
                  and e.movement_type = 'platform_fee'
                  and e.direction = 'inflow'
                  and e.occurred_at >= p_from
                  and e.occurred_at < (p_to + 1)
              ), 0),
          s.currency, pa.currency, s.approved_at::date
        )
        else 0 end), 0)::bigint as net_cents,
      count(s.id) filter (where s.status in ('approved','partially_refunded','refunded','chargeback'))::int as sales_count,
      pa.operator_share_bps, pa.creator_share_bps
    from partnerships pa
    join creators c on c.id = pa.creator_id
    left join sales s on s.partnership_id = pa.id
      and s.approved_at >= p_from and s.approved_at < (p_to + 1)
      and s.deleted_at is null
    where pa.workspace_id = p_workspace
    group by pa.id, pa.name, c.name, pa.currency, pa.operator_share_bps, pa.creator_share_bps
    order by coalesce(sum(case when s.status in ('approved','partially_refunded','refunded','chargeback')
      then convert_cents(
        p_workspace,
        s.net_cents
          - coalesce((
              select sum(ev.amount_cents)::bigint
              from sale_refund_events ev
              where ev.sale_id = s.id
                and ev.occurred_at >= p_from
                and ev.occurred_at < (p_to + 1)
            ), 0)
          + coalesce((
              select sum(e.amount_cents)::bigint
              from ledger_entries e
              where e.reference_type = 'sale'
                and e.reference_id = s.id
                and e.movement_type = 'platform_fee'
                and e.direction = 'inflow'
                and e.occurred_at >= p_from
                and e.occurred_at < (p_to + 1)
            ), 0),
        s.currency, pa.currency, s.approved_at::date
      )
      else 0 end), 0) desc
  ) t;

  select count(*) into v_review_count
  from sales
  where workspace_id = p_workspace and classification_status = 'review' and deleted_at is null;
  select count(*) into v_pending_count
  from settlements
  where workspace_id = p_workspace and status = 'approved';
  select count(*) into v_payables_pending
  from payables
  where workspace_id = p_workspace and status in ('pending','partial');
  select count(*) into v_sync_failures
  from sync_runs
  where workspace_id = p_workspace
    and status in ('failed','partial')
    and started_at >= now() - interval '7 days';
  select count(*) into v_unreconciled
  from payments
  where workspace_id = p_workspace and status = 'posted' and ledger_entry_id is null;
  select count(distinct s.id) into v_canceled_active
  from sales s
  join ledger_entries e
    on e.reference_type = 'sale' and e.reference_id = s.id
  where s.workspace_id = p_workspace
    and (s.status = 'canceled' or s.deleted_at is not null)
    and e.movement_type in ('sale_income','platform_fee','affiliate_fee')
    and e.reverses_entry_id is null
    and not exists (select 1 from ledger_entries rv where rv.reverses_entry_id = e.id);

  select string_agg(distinct cur, ', ') into v_missing_rates from (
    select distinct currency as cur from sales where workspace_id = p_workspace and deleted_at is null
    union select distinct currency from expenses where workspace_id = p_workspace and voided_at is null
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
      'detail', 'Registra el pago para cerrar el periodo.', 'link', '/pagos'));
  end if;
  if v_payables_pending > 0 then
    v_alerts := v_alerts || jsonb_build_array(jsonb_build_object(
      'level', 'warning', 'title', v_payables_pending || ' obligación(es) pendientes',
      'detail', 'Revisa vencimientos y pagos parciales en el centro de pagos.', 'link', '/pagos'));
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
  if v_sync_failures > 0 then
    v_alerts := v_alerts || jsonb_build_array(jsonb_build_object(
      'level', 'error', 'title', v_sync_failures || ' sincronización(es) Hotmart con error',
      'detail', 'Revisa la última sincronización y reintenta los eventos fallidos.', 'link', '/configuracion'));
  end if;
  if v_unreconciled > 0 then
    v_alerts := v_alerts || jsonb_build_array(jsonb_build_object(
      'level', 'warning', 'title', v_unreconciled || ' pago(s) sin asiento contable',
      'detail', 'Hay pagos registrados sin movimiento de libro asociado.', 'link', '/pagos'));
  end if;
  if v_canceled_active > 0 then
    v_alerts := v_alerts || jsonb_build_array(jsonb_build_object(
      'level', 'error', 'title', v_canceled_active || ' venta(s) anuladas con asientos activos',
      'detail', 'Ejecuta una revisión de integridad del libro financiero.', 'link', '/finanzas'));
  end if;
  if v_gross > 0 and v_refunds * 10000 / v_gross > 1000 then
    v_alerts := v_alerts || jsonb_build_array(jsonb_build_object(
      'level', 'warning', 'title', 'Tasa de reembolsos elevada',
      'detail', 'Los reembolsos superan el 10% de las ventas brutas del periodo.', 'link', '/ventas'));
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
  v_zero_product uuid := '00000000-0000-0000-0000-000000000000'::uuid;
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

  select count(*) into v_sales_count
  from sales s
  where s.partnership_id = p_partnership
    and s.status <> 'canceled'
    and s.deleted_at is null
    and s.approved_at >= p_from
    and s.approved_at < (p_to + 1);

  for r in
    select
      coalesce(s.product_id, v_zero_product) as product_id,
      coalesce(pr.name, 'Sin producto') as product_name,
      coalesce(pr.operator_share_bps_override, v_ver_operator_bps, v_p.operator_share_bps) as operator_bps,
      coalesce(sum(case when s.approved_at >= p_from and s.approved_at < (p_to + 1)
        then convert_cents(v_p.workspace_id, s.gross_cents, s.currency, v_currency, s.approved_at::date) end), 0)::bigint as gross,
      coalesce((
        select sum(convert_cents(v_p.workspace_id, ev.amount_cents, ev.currency, v_currency, ev.occurred_at::date))
        from sale_refund_events ev
        join sales sx on sx.id = ev.sale_id
        where sx.partnership_id = p_partnership
          and sx.status <> 'canceled'
          and sx.deleted_at is null
          and coalesce(sx.product_id, v_zero_product) = coalesce(s.product_id, v_zero_product)
          and ev.occurred_at >= p_from
          and ev.occurred_at < (p_to + 1)
      ), 0)::bigint as refunds,
      coalesce(sum(case when s.approved_at >= p_from and s.approved_at < (p_to + 1)
        then convert_cents(v_p.workspace_id, s.fee_cents + s.affiliate_cents, s.currency, v_currency, s.approved_at::date) end), 0)::bigint as fees,
      coalesce((
        select sum(convert_cents(v_p.workspace_id, e.amount_cents, e.currency, v_currency, e.occurred_at::date))
        from ledger_entries e
        join sales sx on sx.id = e.reference_id
        where sx.partnership_id = p_partnership
          and sx.deleted_at is null
          and e.reference_type = 'sale'
          and e.movement_type = 'platform_fee'
          and e.direction = 'inflow'
          and coalesce(sx.product_id, v_zero_product) = coalesce(s.product_id, v_zero_product)
          and e.occurred_at >= p_from
          and e.occurred_at < (p_to + 1)
      ), 0)::bigint as refunded_fees
    from sales s
    left join products pr on pr.id = s.product_id
    where s.partnership_id = p_partnership
      and s.status <> 'canceled'
      and s.deleted_at is null
      and s.approved_at >= p_from
      and s.approved_at < (p_to + 1)
    group by 1, 2, 3, s.product_id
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

  for r in
    select e.amount_cents, e.currency, e.paid_by, e.incurred_at
    from expenses e
    where e.workspace_id = v_p.workspace_id and e.partnership_id = p_partnership
      and e.kind = 'expense' and e.deductible and e.voided_at is null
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
        'product_id', nullif(r.line ->> 'product_id', v_zero_product::text),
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

-- ---------------------------------------------------------------------------
-- Grants preserved for recreated functions.
-- ---------------------------------------------------------------------------
revoke all on function update_sale_status(uuid, sale_status) from public, anon;
grant execute on function update_sale_status(uuid, sale_status) to authenticated;
revoke all on function register_sale(uuid, uuid, sale_status, bigint, character(3), bigint, bigint, sale_source, text, text, text, text, text, integer, timestamptz, hotmart_funding_status, jsonb) from public, anon;
grant execute on function register_sale(uuid, uuid, sale_status, bigint, character(3), bigint, bigint, sale_source, text, text, text, text, text, integer, timestamptz, hotmart_funding_status, jsonb) to authenticated;
revoke all on function safe_delete(uuid, text, uuid, text) from public, anon;
grant execute on function safe_delete(uuid, text, uuid, text) to authenticated;
revoke all on function dashboard_summary(uuid, date, date) from public, anon;
grant execute on function dashboard_summary(uuid, date, date) to authenticated;
revoke all on function settlement_preview(uuid, date, date) from public, anon;
grant execute on function settlement_preview(uuid, date, date) to authenticated;
grant execute on function create_payable(uuid,text,text,text,bigint,character(3),date,uuid,text) to authenticated;

commit;
