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
