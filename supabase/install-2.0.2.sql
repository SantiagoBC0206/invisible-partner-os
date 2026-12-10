-- ============================================================================
-- INVISIBLE PARTNER OS 2.0.2 — correcciones de auditoría
-- Aplica únicamente la migración 0013 sobre una base 2.0.1.
-- No borra datos existentes. Ejecútalo completo en Supabase → SQL Editor.
-- Generado el 2026-12-10T03:50:30.094Z
-- ============================================================================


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
drop function if exists create_expense(uuid, text, bigint, character(3), expense_kind, uuid, uuid, uuid, uuid, paid_by, boolean, timestamptz, text, uuid);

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
