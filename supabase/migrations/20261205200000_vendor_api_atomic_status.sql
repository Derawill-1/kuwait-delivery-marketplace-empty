-- Vendor API account status change as ONE atomic database transaction.
-- NOT APPLIED to any database yet: requires explicit approval. Rollback notes at the bottom.
--
-- Why: the Edge Function previously changed the status, revoked keys, wrote the vendor notification and wrote the
-- audit entry as separate requests, so a failure part-way left half-finished state (e.g. "suspended" with live keys).
-- A single PL/pgSQL function runs in one transaction: any failure raises, and PostgreSQL rolls back EVERYTHING.
--
-- Design
--   * Callable only by service_role (the vendor-api Edge Function). Revoked from PUBLIC, anon and authenticated.
--   * Re-checks the acting Admin itself (active admin_staff + role permission 'vendors.manage' or '*'), so the
--     permission rule holds even if the caller code were wrong. The Edge Function still checks first (defence in depth).
--   * Locks the account row (FOR UPDATE): concurrent changes serialise; the loser re-reads the new status and is
--     validated against the lifecycle. Optional p_expected_status rejects a decision made on a stale screen.
--   * Lifecycle (mirrors src/vendorApiStatus.ts):
--       pending -> active | revoked;  active -> suspended | revoked;  suspended -> active | revoked;  revoked -> nothing.
--   * Suspend/revoke revoke every active credential in the same transaction; the vendor notification states the number
--     of keys REALLY revoked by this transaction (never claims revocation that did not happen).
--   * Errors use dedicated SQLSTATEs the Edge Function maps to HTTP statuses:
--       RA403 forbidden, RA404 not found, RA409 conflict (stale or illegal transition), RA422 invalid input / vendor not eligible.

create or replace function public.rabta_vendor_api_set_status(
  p_actor uuid,
  p_vendor uuid,
  p_status text,
  p_reason text default null,
  p_expected_status text default null
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_staff record;
  v_perms text[];
  v_current text;
  v_vendor_status text;
  v_reason text := nullif(left(btrim(coalesce(p_reason, '')), 300), '');
  v_revoked integer := 0;
  v_title text;
  v_body text;
  v_allowed boolean;
begin
  -- 1. Admin authorisation (re-verified inside the transaction)
  select s.role_key, s.is_active into v_staff from public.admin_staff s where s.user_id = p_actor;
  if not found or not v_staff.is_active then
    raise exception 'Active Admin access is required.' using errcode = 'RA403';
  end if;
  select r.permissions into v_perms from public.admin_roles r where r.role_key = v_staff.role_key;
  if v_perms is null or not ('*' = any(v_perms) or 'vendors.manage' = any(v_perms)) then
    raise exception 'Your Admin role does not have permission for this action.' using errcode = 'RA403';
  end if;

  -- 2. Input
  if p_status is null or p_status not in ('active', 'suspended', 'revoked') then
    raise exception 'Invalid API account status.' using errcode = 'RA422';
  end if;
  if p_expected_status is not null and p_expected_status not in ('pending', 'active', 'suspended', 'revoked') then
    raise exception 'Invalid expected API account status.' using errcode = 'RA422';
  end if;

  -- 3. Lock the account row: concurrent changes for this vendor queue here and re-read the committed status.
  select a.status into v_current from public.vendor_api_accounts a where a.vendor_user_id = p_vendor for update;
  if not found then
    raise exception 'This vendor has no API application.' using errcode = 'RA404';
  end if;
  if p_expected_status is not null and p_expected_status <> v_current then
    raise exception 'The API status changed to % while you were deciding. Refresh and review before acting.', v_current
      using errcode = 'RA409';
  end if;

  -- 4. Lifecycle
  v_allowed := case v_current
    when 'pending'   then p_status in ('active', 'revoked')
    when 'active'    then p_status in ('suspended', 'revoked')
    when 'suspended' then p_status in ('active', 'revoked')
    else false end;
  if not v_allowed then
    raise exception 'An API integration that is % cannot be changed to %.', v_current, p_status using errcode = 'RA409';
  end if;

  -- 5. Activation requires an active, non-suspended Vendor
  if p_status = 'active' then
    select vp.account_status into v_vendor_status from public.vendor_profiles vp where vp.user_id = p_vendor;
    if v_vendor_status is distinct from 'active' then
      raise exception 'The Vendor account must be approved and active before API access can be enabled.' using errcode = 'RA422';
    end if;
  end if;

  -- 6. Status change
  update public.vendor_api_accounts set
    status = p_status,
    updated_at = now(),
    approved_by = case when p_status = 'active' then p_actor else approved_by end,
    approved_at = case when p_status = 'active' then now() else approved_at end,
    suspended_at = case when p_status = 'active' then null when p_status = 'suspended' then now() else suspended_at end,
    suspension_reason = case when p_status = 'active' then null
                             when p_status = 'suspended' then coalesce(v_reason, 'Suspended by Admin')
                             else suspension_reason end
  where vendor_user_id = p_vendor;

  -- 7. Credential revocation (same transaction); count what actually changed
  if p_status <> 'active' then
    update public.vendor_api_credentials set status = 'revoked', revoked_at = now()
      where vendor_user_id = p_vendor and status = 'active';
    get diagnostics v_revoked = row_count;
  end if;

  -- 8. Vendor notification: text derived from what this transaction really did
  if p_status = 'active' then
    v_title := 'Your API access is approved';
    v_body := 'RABTA approved your API integration. You can now create credentials.';
  elsif p_status = 'suspended' then
    v_title := 'Your API access is suspended';
    v_body := coalesce(v_reason, 'RABTA suspended your API integration.') ||
      case when v_revoked > 0 then format(' %s active API key(s) were revoked.', v_revoked) else ' You had no active API keys.' end;
  else
    v_title := 'Your API access was revoked';
    v_body := coalesce(v_reason, 'RABTA revoked your API integration. This cannot be reversed.') ||
      case when v_revoked > 0 then format(' %s active API key(s) were revoked.', v_revoked) else ' You had no active API keys.' end;
  end if;
  insert into public.notifications (user_id, kind, title, body, link_section, data)
    values (p_vendor, 'vendor_api_status', v_title, v_body, 'api',
            jsonb_build_object('status', p_status, 'revoked_credentials', v_revoked));

  -- 9. Audit entry (same transaction: if it cannot be written, nothing above is kept)
  insert into public.admin_audit_log (actor_id, action, target_type, target_id, details)
    values (p_actor, 'vendor_api.account_status_changed', 'vendor_api', p_vendor::text,
            jsonb_build_object('from', v_current, 'status', p_status, 'reason', v_reason, 'revoked_credentials', v_revoked));

  return jsonb_build_object('vendor_user_id', p_vendor, 'status', p_status, 'previous_status', v_current,
                            'revoked_credentials', v_revoked, 'notified', true, 'audited', true);
end;
$$;

revoke all on function public.rabta_vendor_api_set_status(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.rabta_vendor_api_set_status(uuid, uuid, text, text, text) to service_role;

-- ROLLBACK (no data is changed by this migration; it only adds one function):
--   drop function if exists public.rabta_vendor_api_set_status(uuid, uuid, text, text, text);
-- Redeploying vendor-api v13 (or any version that does not call this function) is then required.
