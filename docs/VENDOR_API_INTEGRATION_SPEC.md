# RABTA Vendor E-commerce API Integration

## Management surfaces
- **Platform Owner native app:** owner-only global enable/disable, integration approvals, emergency suspension and high-level exposure.
- **Admin website:** API Management workspace for vendor API access approvals, credential suspension/revocation, integration review and the Owner-only global enable/disable control. Finance-only payment actions are not part of the vendor API wallet.
- **Vendor web and native apps:** dedicated API Integration navigation, request API access, view status, generate/revoke credentials and configure HTTPS webhooks. The Wallet contains only available cancellation/refund credit and one consolidated History card; manual payment details appear only when a manual order has an amount due.

## Security
- Vendor API credentials are high-entropy opaque secrets. Store only SHA-256 hashes and non-secret prefixes; show raw credentials once.
- Keep Supabase secret/service-role keys, provider credentials and webhook signing secrets exclusively server-side.
- Enforce HTTPS, per-vendor scopes, rate limits, strict payload validation, idempotency, audit logs and signed webhooks with event IDs/timestamps.
- Vendor API credentials authenticate an integration, not an end customer.
- API-created orders must use the same server-side order validation, pricing, dispatch, compliance and financial rules as manual orders.
- Vendor tenant isolation must be enforced on every read, update, cancellation and webhook subscription.

## Checkout-based billing — no upfront API wallet top-up
- Vendors do not submit a payment reference or pre-fund a RABTA API wallet from the Wallet section.
- API order intake remains disabled until RABTA completes and approves the e-commerce checkout billing contract.
- The future connector must obtain an authoritative payment/balance result from the vendor's e-commerce platform or configured payment provider. Never trust a client-supplied balance or payment status.
- If the external checkout cannot cover the RABTA delivery charge, return a clear `payment_required` result to the e-commerce platform. Do not create a dispatchable order. The e-commerce platform must ask the buyer/vendor to complete payment through its own checkout, then retry with the same idempotency key or confirm payment through the approved callback.
- RABTA's cancellation/refund credit wallet remains separate from e-commerce product payments. No vendor top-up form is exposed.

## Order lifecycle and webhooks
Initial API operations after release:
- Create a delivery request using a vendor external order reference.
- Fetch the vendor's own order status.
- Request cancellation.
- Subscribe to accepted/status changed/picked up/delivered/cancelled/return started/returned/payment required/payment settled/return exception events.

Use per-vendor idempotency keys. Reusing a key with the same request returns the original response; reusing it with a different request is rejected. External order references are unique per vendor.

## Cancellation and returns — recommended financial policy
RABTA controls the delivery service fee, not the customer's product payment. Therefore:
1. **Cancelled before rider acceptance/assignment:** release any delivery-fee reservation in full. If RABTA has already collected the delivery fee, credit the full amount to the vendor's RABTA wallet.
2. **Cancelled after rider acceptance but before pickup:** deduct only the configured, disclosed cancellation charge when the cancellation is vendor/customer-caused and not a RABTA/rider fault. Credit the remaining delivery-fee amount to the vendor's RABTA wallet.
3. **Cancelled after pickup / failed delivery:** apply the configured outbound/return delivery charges based on actual service performed. Credit only the remaining amount after those charges and after the return is reconciled.
4. **Customer product refund:** the e-commerce platform/payment provider handles the customer's product and checkout refund. RABTA sends a signed cancellation/return/refund event to the e-commerce platform; RABTA does not directly refund product value.
5. **RABTA delivery-fee refund:** refund/release goes to the vendor's RABTA wallet credit, or releases the original API reservation if the future billing design uses a reservation. It does not silently disappear into the e-commerce store balance.
6. **RABTA/rider fault:** do not charge the vendor a cancellation penalty for a platform/rider failure. Refund the delivery fee as a wallet credit or release the reservation in full.
7. **Returns:** distinguish a customer product return from a failed-delivery return. Record reason, package condition, proof, return route/charge, vendor receipt confirmation and any approved exception. A return does not automatically refund every delivery fee.

Every charge, refund, release and adjustment must be an immutable ledger entry linked to the original order and visible in the vendor's single **History** view. The history must show order source (manual/API), external order reference, service fee, payment state, cancellation/return reason, charge, refund/credit and timestamps.

## Insurance
Display delivery fee and insurance premium separately. Never label a shipment insured unless an active policy actually covers that shipment and eligibility is verified.

## Release sequence
1. Schema foundation and source attribution.
2. Owner/Admin API settings and Vendor API Integration screens.
3. Checkout-based billing contract and authoritative payment verification.
4. Shared server-side route quote, order validation, idempotency and atomic billing transaction.
5. Signed webhook dispatcher, retries and event replay protection.
6. Cancellation/return state machine and financial reconciliation.
7. Contract/security/load/end-to-end tests with a sandbox vendor store.
8. Activate production only after verified payment, webhook, insurance and monitoring readiness.

## Current implementation status (2026-12-02)
- API schema, credential hashing, vendor API access review and Owner-only global access switch are deployed to Dev.
- Vendor web and native API settings are exposed; Admin web and Owner native API management are exposed.
- Vendor-facing upfront API top-ups have been removed and the server rejects new top-up submissions.
- API order creation and webhook dispatch remain intentionally disabled. Credentials/webhook configuration do not mean the connector can yet create live orders.
- Full Owner reset workflow now clears operational, finance, compliance, automation and audit test records, private rider documents, and non-owner Auth users while preserving the Owner login and platform configuration.
