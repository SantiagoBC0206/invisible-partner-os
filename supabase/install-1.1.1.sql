-- ============================================================================
-- INVISIBLE PARTNER OS — parche de seguridad v1.1.1
-- Ejecutar UNA VEZ en Supabase → SQL Editor.
-- Revoca el acceso público a funciones internas del motor financiero.
-- ============================================================================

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
