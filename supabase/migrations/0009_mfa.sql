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
