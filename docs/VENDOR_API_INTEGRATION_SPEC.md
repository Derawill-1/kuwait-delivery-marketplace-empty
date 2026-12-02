# RABTA Vendor E-commerce API Integration

**Status:** Approved architecture and backend foundation. The full API gateway and operational screens remain subsequent implementation work.

## Management surfaces
- **Owner/Super Admin app:** global enable/disable, policy controls, integration health, emergency suspension and high-level financial exposure. Owner-only actions remain separate from departmental staff.
- **Admin website:** dedicated API Management workspace for vendor application approvals, credential suspension/revocation, request/error monitoring, payment top-up review, webhook retries, order lookup and audit. Finance actions require finance permissions or explicit delegation.
- **Vendor web and native apps:** API access request, integration documentation, one-time credential display/rotation, HTTPS webhook setup, connection testing, own API order activity, prepaid balance and top-up history.

## Security
- Vendor API credentials are high-entropy opaque secrets. Store only SHA-256 hashes and non-secret prefixes; show raw credentials once.
- Keep Supabase secret/service-role keys, provider credentials and webhook signing secrets exclusively server-side.
- Enforce HTTPS, per-vendor scopes, rate limits, strict payload validation, idempotency, audit logs and signed webhooks with event IDs/timestamps.
- Vendor API credentials authenticate an integration, not an end customer.
- API-created orders must use the same server-side order validation, pricing, dispatch, compliance and financial rules as manual orders.

## API prepaid delivery balance
The API prepaid balance is separate from the existing cancellation/refund credit wallet. A vendor submits amount, payment method and transaction reference for top-up. The request remains pending; a reference alone never credits the account. Finance confirms only after actual receipt is verified by bank/provider records or a reliable provider verification API. Confirmed top-ups create immutable credit ledger entries.

Order creation must calculate the delivery charge server-side and atomically reserve funds. If funds are insufficient, return payment_required and create no dispatchable order. Reservations are settled, charged or released according to the actual delivery/cancellation/return outcome. Available and reserved balances must never become negative.

## Order lifecycle and webhooks
Initial API operations: create delivery request using vendor external order reference; fetch own order status; request cancellation; subscribe to order accepted/status changed/picked up/delivered/cancelled/return started/returned/payment required/payment settled/return exception events.

Use per-vendor idempotency keys. Reusing a key with the same request returns the original response; reusing it with a different request is rejected. External order references are unique per vendor.

## Cancellation and returns
- Before rider assignment: release the reservation.
- After assignment but before pickup: apply only an authorized configured cancellation charge; release the remainder.
- After pickup: apply configured delivery/return charges and initiate the return workflow.
- Distinguish vendor-caused cancellations from RABTA/rider failures; do not charge vendors for platform/rider fault as if vendor-caused.
- Distinguish customer product returns from failed-delivery returns.
- Record return reason, package condition and proof; notify vendor by webhook.
- Complete only after vendor receipt confirmation or authorized exception resolution.
- Reconcile every refund/release against the original reservation; a return does not automatically refund every fee.

## Insurance
Display delivery fee and insurance premium separately. Never label a shipment insured unless an active policy actually covers that shipment and eligibility is verified.

## Release sequence
1. Schema foundation: API accounts, hashed credentials, prepaid ledger, top-up requests, webhook configuration/outbox, idempotency and order source attribution.
2. Admin API Management and Vendor API Integration screens with role-scoped actions.
3. Server-side API gateway, credential issue/rotate/revoke and shared order creation.
4. Signed webhook dispatcher, retries and event replay protection.
5. Finance confirmation and balance reconciliation.
6. Cancellation/return state machine and financial reconciliation.
7. Contract/security/load/end-to-end tests with a sandbox vendor store.
8. Activate production only after verified payment, webhook, insurance and monitoring readiness.

## Acceptance criteria
- Unapproved/suspended vendor and revoked/expired credentials cannot create orders.
- Duplicate idempotent requests never create duplicate orders or charges.
- Insufficient balance creates no order and no dispatch.
- Pending top-ups do not increase balance; Finance alone confirms verified receipts.
- API balance never mixes with cancellation/refund credit.
- Cancellation/return charges reconcile to one original reservation and cannot double-apply.
- Webhook delivery is signed, retryable and deduplicated.
- Vendor data is tenant-isolated; Owner controls are not inherited by departmental Admin staff.
- No raw API credential or Supabase secret appears in client code or logs.


## Current implementation status (2026-12-02)
- Applied Dev database migrations: API schema, Finance-confirmed top-up ledger transaction, and Owner-only global access switch.
- Deployed `vendor-api` Edge Function. Vendor web/native workspaces and Admin web/Owner native controls are being connected.
- API order creation and webhook dispatch remain intentionally disabled until a shared server-side route/pricing/reservation transaction and signed retryable dispatcher are complete. Never treat an API key or submitted payment reference as proof of a payable order or payment.
