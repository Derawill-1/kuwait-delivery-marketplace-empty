# E-commerce Gateway — Canonical RABTA Order and Payment Integration

**Status:** Read-only integration investigation; implementation contract for the isolated gateway branch.  
**Environment inspected:** Supabase project `rabta-dev` (`wqsmorcuqyqbecacazpq`), not assumed to be production.  
**Live Vendor API:** Edge Function `vendor-api` version 13, active, `verify_jwt=false`.  
**No database changes or function deployments were made during this investigation.**

## 1. Verified live state

The current database has a canonical vendor order/payment RPC:

```sql
public.vendor_submit_order_with_payment(
  p_orders jsonb,
  p_legs jsonb,
  p_singles jsonb,
  p_live_factor numeric,
  p_payment_reference text,
  p_idempotency_key text
) returns jsonb
```

The function is SECURITY DEFINER with `search_path = public`. Its observed behavior:
- Requires an authenticated vendor user context (`auth.uid()`).
- Requires a non-empty idempotency key.
- Currently permits vendor profile account states `active` and `pending`; this is a product eligibility decision that must not be silently changed.
- Acquires a transaction-scoped advisory lock for vendor + idempotency key.
- Replays the stored result from `vendor_order_submissions` when the same vendor/key is submitted again.
- Accepts 1–7 delivery requests.
- Creates a single order or uses `create_delivery_batch` for a multi-order batch.
- Calls RABTA pricing functions for the order/batch.
- Applies eligible vendor credit through `rabta_settle_orders_from_credit`.
- For any remaining amount, requires a payment reference and creates a `vendor_payment_records` record; the orders remain `awaiting_verification` until Finance confirms receipt.
- Stores the result against the idempotency key.

The live Vendor API v13 currently explicitly returns HTTP 503 for order intake. It reports that route verification, verified e-commerce checkout billing, idempotency and signed webhook processing must be deployed before intake is enabled.

The live database already contains:
- `vendor_api_accounts`, `vendor_api_credentials`, `vendor_api_webhooks`, `vendor_api_idempotency`, `vendor_api_event_outbox`.
- `delivery_orders.source_channel`, `external_order_reference`, and `api_integration_vendor_user_id`.
- `vendor_order_submissions` for the canonical vendor submission idempotency path.

## 2. Integration constraint: do not call the existing RPC as service role blindly

The canonical RPC depends on `auth.uid()`. A raw service-role RPC call does not automatically establish the authenticated vendor identity. The gateway must not work around this by trusting a caller-supplied vendor UUID or by setting arbitrary client claims.

Before order intake can be enabled, implement a narrowly scoped database service boundary that:
1. Receives a server-verified integration connection/credential identity.
2. Resolves the vendor owner from that trusted connection record, never from request JSON.
3. Verifies the vendor and API connection are active and not revoked/suspended.
4. Enforces owner-level global API pause and per-connection eligibility.
5. Uses the same canonical validation, pricing, credit settlement, payment-first and order-number allocation logic as the existing vendor RPC.
6. Enforces a unique external-order reference per vendor/connection and durable idempotency under concurrent duplicate submissions.
7. Writes audit and integration-event records atomically with the order submission.

Preferred refactor: extract shared vendor order creation/payment-first work into an internal database routine that takes an explicit trusted vendor identity. Keep the current user-facing RPC as an authenticated wrapper around that routine. Add a separate service-role-only API wrapper that resolves the vendor from a validated integration connection and calls the same internal routine. Do not duplicate the pricing or payment business rules in TypeScript.

Any SECURITY DEFINER routines must use a fixed safe search_path, explicit grants (revoke PUBLIC/anon/authenticated as appropriate), strict caller checks, and tests for unauthorized invocation. The service-role-only wrapper must not be executable by browser roles.

## 3. Request-to-domain mapping

The external store request is a delivery instruction, not a RABTA order record. The gateway must:
- Resolve the connection, vendor, pickup location and approved business context from stored server-side records.
- Validate recipient name, phone and drop-off address as per-delivery contact data. Do not create a separate RABTA consumer account/profile.
- Validate supported schedule and delivery constraints.
- Calculate route/distance/duration through a trusted routing provider on the server; do not accept external fee, rider pay, platform fee, price, paid state, dispatch state, rider ID or RABTA order number.
- Resolve the server's current RABTA pricing factor and pricing policy.
- Map the validated delivery details into the canonical order routine.
- Keep store merchandise payment separate from RABTA delivery-fee settlement. A Shopify/WooCommerce order marked paid is not proof that the RABTA delivery fee has been received.

## 4. Payment-first behavior

- If vendor credit fully covers the request, the canonical settlement path may mark it paid according to existing RABTA ledger rules.
- If an amount remains due, create the existing pending payment record using the store's supported RABTA delivery-fee payment flow.
- Never dispatch or expose a task to riders until the authoritative RABTA payment state is confirmed.
- Never mark a payment paid because the source store reports its merchandise checkout as paid.
- The gateway response should clearly distinguish request accepted, payment required, payment awaiting verification and dispatch eligibility.
- Payment reference uniqueness, order idempotency and external order reference uniqueness must be enforced server-side under concurrency.

## 5. Required implementation sequence

1. Finalize the connection model: provider, canonical store identity, vendor owner, encrypted OAuth credentials, status and scopes.
2. Define a migration that adds a stable connection ID to the existing integration order fields and adds a unique constraint for `(connection_id, external_order_reference)`. Preserve existing data and legacy null rows.
3. Add durable inbound event receipt storage with provider event ID uniqueness, request hash, processing status and bounded retention.
4. Add provider-specific verification:
   - Shopify: verify the raw webhook body with the store's webhook secret and bind the shop domain to the stored connection.
   - WooCommerce: verify the raw body using `X-WC-Webhook-Signature` and bind the configured webhook ID/store identity.
   - Custom API: use the shared RABTA HMAC helper in `supabase/functions/_shared/ecommerce-signature.mjs`.
5. Add the internal canonical order routine and service-role-only API wrapper, with SQL security review.
6. Add server-side route lookup and price calculation.
7. Connect verified payment-first settlement and idempotent external-order mapping.
8. Add the outbound status-event outbox dispatcher with retry/dead-letter visibility and strict SSRF/DNS protections.
9. Keep intake feature-disabled until staging tests cover auth, duplicate deliveries, concurrency, payment, cancellation/returns and webhook retries.

## 6. Open product decisions that remain unchanged

- Whether vendors with overall account status `pending` may submit paid delivery requests is still unresolved. Contact verification status `verified` is not the same as overall account status `active`.
- The first provider pilot is not selected.
- Commercial billing policy and delivery-fee payment mechanism for e-commerce stores must be finalized before intake.
- Store-specific pickup locations and retention periods require an explicit policy.
- Production rollout requires separate approval.

## 7. Explicit safety boundary

This document is based on read-only schema/function inspection. It does not authorize or perform:
- Database migrations or data writes.
- Edge Function deployment or changes to the live Vendor API v13.
- Enabling order intake or changing the global API switch.
- Creating store credentials or webhooks.
- Production or staging order submissions.
