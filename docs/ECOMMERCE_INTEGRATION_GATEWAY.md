# RABTA E-commerce Integration Gateway
**Status:** Foundation specification — not production implementation  
**Workstream:** `rabta/ecommerce-gateway-foundation`  
**Baseline:** Created from `rabta/native-suite-consolidated`; isolated from the active Claude development branch.

## 1. Purpose

Allow an approved RABTA Vendor to connect an existing e-commerce store so eligible orders can become RABTA delivery requests automatically. The store remains the merchant's sales channel and system of record for the retail order. RABTA remains the delivery-task marketplace connecting businesses with independent riders.

Initial connector targets:
- Shopify
- WooCommerce
- Adobe Commerce / Magento
- Custom e-commerce platforms through the documented RABTA API

This specification does not claim that these connectors are implemented or live.

## 2. Existing implementation facts to preserve

The current Vendor API handler already has:
- Vendor API account requests and Admin approval lifecycle.
- Vendor API credentials with one-time secret display and hashed key storage.
- Vendor webhook endpoint registration, currently awaiting Admin review.
- A global Vendor API enable switch.
- A `POST /v1/orders` route that deliberately returns `503 ORDER_INTAKE_NOT_ENABLED`.
- An explicit response that order intake is disabled until server-side route verification, verified e-commerce checkout billing, idempotency and signed webhook processing are deployed.
- A `checkout_based_pending` billing mode; upfront API wallet top-ups are disabled.

Do not bypass these controls. Vendor API v14 atomic status management is a separate prerequisite and remains subject to its existing approval gate.

## 3. Product boundaries

- No RABTA consumer account, consumer app, or persistent consumer profile.
- Recipient name, phone and delivery address are collected only as necessary for an individual delivery and retained under the approved delivery-data retention policy.
- No company-affiliated rider onboarding. Existing independent rider registration remains unchanged.
- The Vendor must own or be authorized to operate the connected store.
- A connected store does not bypass Vendor approval, API approval, pricing, payment, category, dispatch or delivery rules.
- API integration creates a delivery request; it does not guarantee rider acceptance.
- Rider acceptance remains voluntary.
- The merchant remains the seller and customer-service owner for the retail purchase. RABTA handles delivery operations within the agreed service scope.
- Existing global RABTA order references and vendor-local references remain authoritative. External store order IDs are stored as external references, not replacements.

## 4. Proposed integration architecture

```text
Shopify / WooCommerce / Adobe Commerce / Custom Store
                    |
          provider webhook / API
                    |
        RABTA Integration Gateway
     signature + source + vendor checks
     schema validation + deduplication
                    |
          normalized delivery request
                    |
     canonical RABTA order-creation path
     pricing + serviceability + billing gate
                    |
          payment-confirmed order
                    |
       RABTA independent rider marketplace
                    |
        delivery lifecycle and status events
                    |
       signed RABTA outbound webhooks
                    |
             connected store
```

The gateway should be an adapter layer, not a second order-management system. It must reuse the same authoritative order creation, pricing, serviceability, payment and dispatch rules as the Vendor dashboard. Do not write directly into delivery/order tables from a connector.

If the existing `create_delivery_batch` RPC cannot safely be called by a server-side integration identity, add a narrowly scoped service-only adapter/RPC that invokes the same domain validation. Do not weaken RLS or expose the service-role key to a store, browser, mobile app or merchant.

## 5. Canonical external order contract

The public contract should be versioned (initial target: `v1`) and provider-neutral.

### Inbound request fields

Required:
- `source.provider`: `shopify`, `woocommerce`, `adobe_commerce`, or `custom`.
- `source.store_id`: RABTA connection identifier, not a secret.
- `source.external_order_id`: stable order identifier in the store.
- `source.event_id`: provider event identifier where available.
- `recipient.name`, `recipient.phone`.
- `pickup.contact_name`, `pickup.phone`, `pickup.address`, and validated coordinates where available.
- `dropoff.address` and validated coordinates where available.
- `package.category` and a concise package description.
- `requested_at` and a stable event timestamp.

Optional:
- Delivery instructions, item summary, declared package value where policy requires it, preferred delivery window and store reference.
- External checkout/payment reference for reconciliation only. It is not proof that RABTA's delivery charge has been paid.

Do not accept a caller-supplied `paid: true`, arbitrary delivery price, rider ID, dispatch status, RABTA order number, or account/vendor identity as authoritative.

### Idempotency

- Require an `Idempotency-Key` for every order-create attempt.
- Enforce a unique key within the vendor connection and operation scope.
- Also enforce uniqueness for `(connection_id, external_order_id)` for the same logical order.
- Store a canonical request hash. Reusing a key with a different request body returns `409 IDEMPOTENCY_CONFLICT`.
- Replaying the same key and same body returns the original result without creating another delivery.
- A provider retry with a different event ID must still not duplicate the same external order.
- Concurrent duplicate requests must be serialized by a database uniqueness constraint/transaction, not only an in-memory check.

### Response model

Before billing is settled, return a stable pending response such as:
- `202 PAYMENT_REQUIRED` with a RABTA payment/checkout reference and expiry, or
- `202 ACCEPTED_PENDING_VALIDATION` when serviceability/pricing checks still need completion.

After all required checks and payment confirmation:
- Return `201 CREATED` with RABTA global order reference, vendor-local reference, current order state and status-resource URL.

For duplicate requests, return the original order/payment result with an explicit idempotent-replay indicator.

Validation failures should use stable machine-readable error codes, including:
- `INVALID_REQUEST`
- `VENDOR_NOT_ELIGIBLE`
- `INTEGRATION_NOT_ACTIVE`
- `SERVICE_NOT_AVAILABLE`
- `PAYMENT_REQUIRED`
- `PAYMENT_NOT_VERIFIED`
- `IDEMPOTENCY_CONFLICT`
- `DUPLICATE_EXTERNAL_ORDER`
- `RATE_LIMITED`

Never return database internals, secrets or raw provider payloads in API errors.

## 6. Billing and dispatch gate — unresolved commercial decision

The current code explicitly disables API order intake until checkout-based billing is verified. Keep that restriction.

Required technical invariant:
1. A delivery request may be validated and priced.
2. A payment intent/checkout reference is created for the RABTA delivery charge under an approved billing model.
3. Payment confirmation is verified server-to-server with the payment provider or an equally trusted settlement source.
4. Amount, currency (KWD unless an explicitly approved currency policy applies), merchant/vendor, payment reference and order association are checked.
5. Only then can the order enter the dispatch-eligible state.

A store's own merchandise payment status or an untrusted `paid=true` field does not prove that RABTA's delivery fee has been settled.

The commercial owner must still decide who is charged for RABTA delivery (merchant account, shopper at store checkout, or another approved arrangement), how refunds and chargebacks work, and whether any credit/settlement terms are allowed. Do not silently choose a billing model or re-enable intake until this decision and the payment-provider design are approved.

No upfront API wallet top-ups. Do not implement a bypass around the existing payment-first order rule.

## 7. Provider adapters

### Shopify
- Prefer an installable Shopify app/OAuth flow with least-privilege scopes.
- Verify Shopify webhook HMAC against the raw request body before parsing or acting.
- Subscribe only to necessary order and cancellation/fulfillment topics.
- Persist provider delivery/event IDs and deduplicate retries.
- Validate the store domain and installation-to-RABTA-vendor ownership.
- Do not request product/customer scopes unrelated to delivery fulfilment.

### WooCommerce
- Use WooCommerce REST API credentials with minimum required read access and webhook management access only where necessary.
- Verify the `X-WC-Webhook-Signature` HMAC against the raw request body.
- Verify the webhook source/topic and configured store identity.
- Deduplicate by webhook delivery ID and external order ID.
- Treat REST polling/reconciliation as a recovery path, not as a reason to skip signature checks on webhooks.

### Adobe Commerce / Magento
- Use an integration with minimum required API resources and a revocable credential.
- Support webhook/event delivery only where the merchant's deployed version and modules provide a reliable signed event mechanism.
- Otherwise use authenticated polling/reconciliation with bounded frequency and cursor/watermark handling.
- Do not assume all Magento/Adobe Commerce versions expose identical native webhook capabilities.

### Custom stores
- Publish a provider-neutral OpenAPI contract.
- Authenticate using per-connection credentials; prefer OAuth 2.0 client credentials or HMAC-signed requests.
- Require timestamp and nonce/event ID for signed requests; enforce a short replay window.
- Provide a sandbox/test connection and example payloads.
- Do not expose service-role credentials or accept arbitrary unsigned callbacks.

## 8. Outbound RABTA events

Initial event catalogue:
- `delivery.request_received`
- `delivery.payment_required`
- `delivery.payment_confirmed`
- `delivery.accepted`
- `delivery.pickup_arrived`
- `delivery.picked_up`
- `delivery.in_transit`
- `delivery.delivered`
- `delivery.cancelled`
- `delivery.return_started`
- `delivery.returned`
- `delivery.exception`

Use a versioned event envelope:
- `id`: unique RABTA event ID.
- `type`: event name.
- `version`: schema version.
- `occurred_at`: UTC timestamp.
- `delivery`: RABTA global and vendor-local references plus the minimum status data.
- `external_reference`: connected store and external order ID.

Delivery guarantees:
- At-least-once delivery with stable event IDs.
- HMAC signature over the exact raw payload, timestamped and documented.
- Retry with exponential backoff and jitter; bounded attempts and dead-letter state.
- Per-connection delivery history and manual retry by authorized Admin.
- Receiver must deduplicate by event ID.
- Never send recipient phone/address in outbound events unless strictly necessary for the merchant's configured fulfilment use case and approved data policy.

## 9. Connection and credential security

- A connection belongs to exactly one approved RABTA Vendor.
- Verify ownership of the store during OAuth or a challenge-based setup.
- Keep store OAuth tokens and API secrets server-side in an approved secret store; never return them in Vendor summary responses.
- Encrypt secrets at rest and support rotation/revocation.
- Store only a hash of RABTA API keys; show a newly issued secret once.
- Enforce least privilege, per-vendor rate limits and per-connection quotas.
- Verify webhook signatures against raw bytes before JSON parsing.
- Protect outbound webhook delivery against SSRF: reject loopback/private/link-local/reserved IPs, validate DNS resolution at connection time, re-check redirects (prefer disallowing redirects), defend against DNS rebinding, and restrict ports/protocols.
- The existing `safeWebhook` URL check is only an initial syntactic/private-host filter; it is not a complete SSRF defence.
- Use constant-time signature comparison.
- Redact authorization headers, webhook secrets, recipient details and payment tokens from logs.
- Audit connect, disconnect, credential rotation, event failures, replay, Admin review and status changes.

## 10. Proposed persistence model (design only; no migration yet)

Names are provisional and must be reconciled against the live schema before implementation:
- `ecommerce_store_connections`: vendor, provider, external store ID/domain, status, scopes, secret reference, connection timestamps.
- `ecommerce_inbound_events`: connection, provider event ID, payload hash, signature result, processing state, attempts and safe error code. Avoid retaining full raw payloads unless required and time-limited.
- `ecommerce_order_links`: connection, external order ID, RABTA delivery/order ID, idempotency key/hash, lifecycle timestamps.
- `ecommerce_webhook_deliveries`: outbound event ID, connection, attempt count, response status, next retry and terminal state.
- Optional `ecommerce_sync_cursors` for providers requiring polling/reconciliation.

All tables should have RLS enabled and deny direct client access by default. Access should be through narrowly scoped Edge Functions/RPCs. Add unique constraints for connection/external-order identity and provider event identity. Keep payment records in the authoritative RABTA payment ledger rather than duplicating balances in connector tables.

## 11. Admin and Vendor experience

Vendor:
- API & Integrations: connect provider, show connection status, rotate/revoke credentials, configure event subscriptions, view sync health and test connection.
- Show which store is connected and which RABTA Vendor account owns it.
- Explain payment setup and order-intake readiness clearly.
- Allow disconnect without deleting delivery or financial history.

Admin:
- Review connection requests and ownership evidence.
- Activate/suspend/revoke integration access with audit trail.
- Inspect redacted health, failed event and retry information.
- Global pause switch for new integration intake; pausing intake must not cancel existing active deliveries.
- No staff member can grant themselves Owner privileges.

## 12. Delivery phases and release gates

### Phase A — foundation (this branch)
- Architecture and canonical contract.
- Provider-specific authentication and event requirements.
- Threat model, data model proposal and connector conformance test plan.
- No live order intake and no schema mutation.

### Phase B — secure generic gateway
- Reconcile live schema and canonical order-creation/payment functions.
- Implement connection and inbound-event persistence.
- Implement authenticated, idempotent order intake behind a disabled feature flag.
- Implement outbound signed events and retry queue.
- Deno type-check, unit tests, SQL tests and replay/concurrency tests.

### Phase C — first production connector
- Start with one provider (recommended: WooCommerce or Shopify based on pilot vendor demand).
- Sandbox installation, order import, cancellation reconciliation and outbound status events.
- Admin monitoring and disconnect/revocation tests.

### Phase D — additional connectors
- Add the next provider using the same canonical contract.
- Add Adobe Commerce/Magento version-aware adapter.
- Add custom API onboarding and documentation.

### Release gate
Do not enable real order intake until all of the following are proven:
- Vendor/API account eligibility is enforced server-side.
- Store ownership and provider signatures are verified.
- Idempotency and concurrency are database-enforced.
- RABTA delivery pricing and serviceability are server-authoritative.
- RABTA delivery payment is independently verified before dispatch.
- Cancellation/refund/return paths are tested.
- Outbound webhook signing, retry and replay protection work.
- RLS/grants, SSRF protection, rate limits and audit logging are reviewed.
- Staging E2E and rollback are documented and approved.

## 13. Explicit non-actions in this foundation phase

- No Supabase migrations or data changes.
- No Edge Function deployment or modification.
- No activation of `/v1/orders`.
- No API v14 deployment or migration.
- No Cloudflare/EAS/Codemagic changes.
- No change to Vendor/Rider registration, rider eligibility or dispatch rules.
- No consumer account/profile system.
