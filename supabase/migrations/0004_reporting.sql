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
