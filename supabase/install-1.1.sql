-- ============================================================================
-- INVISIBLE PARTNER OS — actualización v1.1.0
-- Ejecutar UNA VEZ en Supabase → SQL Editor.
-- Requiere que la v1.0.0 ya esté instalada (tu proyecto la tiene).
-- Añade: datos de demostración, hitos de fondeo Hotmart y 2FA con AAL2.
-- ============================================================================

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
