# Vendor API status change — atomic design (NOT DEPLOYED, NOT APPLIED)

Affects: shared backend (Supabase), web departmental Admin portal and native Owner/Super Admin app (both call `vendor-api` `admin_set_status`; request/response shape is backward compatible).

## Flow
1. Edge Function `vendor-api` verifies the session with `auth.getUser(token)` (verify_jwt is off because vendor API keys are not JWTs).
2. It checks the Admin has `vendors.manage` (or `*`), validates input, then makes ONE call: `rpc('rabta_vendor_api_set_status', {p_actor, p_vendor, p_status, p_reason, p_expected_status})`.
3. The function (SECURITY DEFINER, service_role only) re-checks the Admin, locks the account row `FOR UPDATE`, validates the lifecycle and optional stale-screen guard, changes the status, revokes active keys, writes the vendor notification (text built from the real revoked-key count) and the audit entry — all in one transaction. Any error rolls everything back.
4. Errors: RA403 → 403, RA404 → 404, RA409 → 409 (illegal/stale transition), RA422 → 422; anything else → 500 "not changed, safe to try again" (nothing was written, so a retry is valid).

## Lifecycle
pending → active | revoked; active → suspended | revoked; suspended → active | revoked; revoked → none.

## Deployment order (requires explicit approval)
1. Apply `supabase/migrations/20261205200000_vendor_api_atomic_status.sql` (adds one function; no table changes).
2. Deploy `vendor-api` v14 (files: `index.ts`, `handler.ts`), verify_jwt off. Deploying the function BEFORE the migration makes status changes fail with 500 (nothing changes).
## Rollback
`drop function if exists public.rabta_vendor_api_set_status(uuid,uuid,text,text,text);` and redeploy vendor-api v13. No data migration involved.

## Tests
- `tests/db/vendor_api_status.test.sh` (scratch PostgreSQL only): all 12 transitions, credential revocation, notification/audit/credential-update failure injection with rollback, authorization, privileges, stale guard, two-session concurrency.
- `tests/unit/vendorApiHandler.test.mjs` (Node): session verification, permissions, RPC error mapping, no side writes, 503 order intake, API-key routes.
