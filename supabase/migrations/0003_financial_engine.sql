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
