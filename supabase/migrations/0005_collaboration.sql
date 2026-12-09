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
