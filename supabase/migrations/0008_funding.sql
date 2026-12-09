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
