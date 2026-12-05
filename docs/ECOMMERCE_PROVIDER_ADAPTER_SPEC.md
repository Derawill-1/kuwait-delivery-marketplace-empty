# RABTA Provider Adapter Specification
**Status:** Design specification — no provider app, webhook or polling connector is deployed by this document.
**Workstream:** `rabta/ecommerce-gateway-foundation`

## 1. Adapter boundary

Each provider adapter translates a provider-specific event or order record into the provider-neutral contract in `ECOMMERCE_GATEWAY_OPENAPI.yaml`. It must not create delivery rows directly or implement a second pricing/payment/dispatch engine.

Adapter pipeline:

1. Identify the configured store connection.
2. Verify provider authentication/signature against the exact raw request bytes where applicable.
3. Verify the store identity is bound to the authenticated RABTA Vendor connection.
4. Enforce timestamp/replay limits and provider-event deduplication.
5. Normalize only the minimum delivery fields.
6. Submit to the shared gateway intake service.
7. Persist a safe processing result and acknowledge/retry according to provider rules.

Provider adapter success means the event was safely accepted for processing. It does not mean a RABTA delivery has been paid, created or assigned to a rider.

## 2. Shopify adapter

### Connection lifecycle
- Use a registered Shopify app and OAuth installation flow.
- Request only the scopes required to read order fulfilment details and manage the selected webhook subscriptions.
- Bind the Shopify shop's canonical domain and Shopify store identifier to one approved RABTA Vendor connection.
- Verify the OAuth callback state and installation identity; do not trust a shop domain supplied by the browser alone.
- Encrypt access tokens in an approved server-side secret store. Never return tokens to the Vendor UI after connection.
- Support uninstall/revocation and remove the connection's ability to submit new requests immediately.

### Webhook intake
- Read the raw request body before JSON parsing.
- Verify Shopify's webhook HMAC header using the app's webhook secret and constant-time comparison.
- Verify the shop domain header against the connection.
- Persist the provider delivery/event identifier and payload hash before processing.
- Deduplicate retries; a replayed delivery must not create another RABTA delivery request.
- Subscribe only to approved order-created/updated/cancelled and fulfilment topics required by the agreed workflow.
- Acknowledge promptly after durable receipt; process asynchronously where required.

### Order normalization
- Use Shopify's stable order identifier as the external order ID.
- Map pickup from the configured store/fulfilment location, not a customer-provided address.
- Map recipient delivery address/contact only when needed for the delivery request.
- Treat Shopify merchandise payment/financial status as store context only, never as proof of RABTA delivery-fee settlement.
- Do not ingest full product catalogs, payment card data, customer history or unrelated customer attributes.

## 3. WooCommerce adapter

### Connection lifecycle
- Require the Vendor to prove control/authorization of the WordPress/WooCommerce store.
- Issue or register a dedicated REST API credential with minimum read permissions for order fulfilment data. Restrict webhook-management permissions to the setup workflow if needed.
- Store credentials encrypted server-side; allow rotation and immediate revocation.
- Bind the canonical HTTPS store URL and WooCommerce instance identity to one RABTA Vendor connection.
- Prevent one store connection from being attached to multiple unrelated Vendor accounts without an explicit ownership-transfer process.

### Webhook intake
- Verify the `X-WC-Webhook-Signature` HMAC against the exact raw body using the configured webhook secret.
- Verify configured source URL/topic and webhook identifier.
- Use the webhook delivery ID where available, plus external order ID, for deduplication.
- Treat webhook delivery as at-least-once; duplicate or out-of-order events must be safe.
- For missed webhook recovery, use authenticated REST polling with bounded rate, pagination and a persisted watermark. Polling must not bypass connection state or order eligibility checks.

### Order normalization
- Use WooCommerce's stable order ID as the external order ID.
- Map pickup from the connection's configured fulfilment location.
- Do not assume every WooCommerce order is ready for delivery: apply explicit merchant-selected order statuses and RABTA eligibility checks.
- Do not treat WooCommerce `processing`, `completed` or a payment gateway status as settlement of the RABTA delivery fee.
- Exclude billing details and line-item fields that are not required for delivery.

## 4. Adobe Commerce / Magento adapter

### Compatibility
- Support must be declared per tested platform version and enabled modules. Do not advertise universal compatibility from one Magento installation.
- Prefer an authenticated event mechanism when the merchant's deployment provides a reliable supported event publisher and verifiable delivery authentication.
- If no suitable event mechanism exists, use authenticated REST polling/reconciliation with bounded frequency, pagination and a durable cursor/watermark.
- Do not assume a generic native signed webhook facility exists across all Adobe Commerce/Magento versions and deployments.

### Credential and data handling
- Use a dedicated integration identity with minimum required API resource permissions.
- Bind the base URL and integration identity to one RABTA Vendor connection.
- Encrypt tokens server-side; rotate/revoke on disconnect or suspected compromise.
- Use stable platform order IDs for external references.
- Validate event/polling cursor integrity, duplicate orders, cancellations and out-of-order updates.
- Do not ingest payment card details, full customer accounts or unrelated catalog data.

## 5. Custom-store adapter

- Use the provider-neutral OpenAPI contract.
- Require a per-connection credential plus HMAC request signing, timestamp and nonce.
- Enforce a short replay window and durable nonce/event deduplication.
- Provide sandbox credentials separate from live credentials.
- Publish language-neutral examples and a test harness.
- Reject caller-supplied vendor identity, RABTA price, payment-settled flags, rider assignment, dispatch status and RABTA order references.
- Require store ownership/authorization evidence before activation.

## 6. Shared event lifecycle and failure handling

Connection states should be explicitly modeled and audited: `pending_review`, `active`, `suspended`, `revoked`. Revoked credentials are permanently invalid. Suspended or revoked connections cannot create new delivery requests. A global intake pause blocks new connector intake without changing already active deliveries.

Inbound event processing states should distinguish receipt from business outcome:
- `received`
- `signature_verified`
- `queued`
- `processing`
- `accepted_pending_validation`
- `payment_required`
- `delivery_created`
- `rejected`
- `retryable_failure`
- `dead_letter`

Do not use provider webhook acknowledgements to imply delivery creation. Record a safe reason code and correlation ID. Avoid retaining complete raw payloads; if temporary retention is necessary for debugging, define access restrictions and a short retention period.

## 7. Outbound delivery status callbacks

RABTA should send provider-neutral, signed status events to a store-specific callback endpoint configured and verified during connection setup.

- Sign the exact serialized body with a per-connection secret and timestamp.
- Include stable RABTA event ID, schema version, event type and occurred-at timestamp.
- Include RABTA global/vendor-local references and the store's external order reference.
- Include recipient phone/address only if a documented merchant use case requires it and the data policy explicitly permits it.
- Retry transient failures with exponential backoff and jitter; make delivery at-least-once.
- Require receivers to deduplicate by RABTA event ID.
- Provide authorized Admin visibility and manual retry for terminal failures.
- Defend against SSRF: require HTTPS, reject loopback/private/link-local/reserved IP ranges, resolve and validate DNS at connection and delivery time, disallow redirects by default, and guard against DNS rebinding.
- Revoke callback secrets on disconnect and rotate them without losing delivery history.

## 8. Provider acceptance checklist

A provider is not marked supported until the exact supported version/configuration passes:
- Connect, verify ownership and disconnect.
- Least-privilege credential review.
- Valid signature accepted; invalid signature and altered body rejected.
- Wrong store identity rejected.
- Duplicate and replayed event suppressed.
- Concurrent duplicate external orders create one delivery only.
- Out-of-order update and cancellation behavior verified.
- RABTA delivery billing gate enforced independently from store checkout.
- Status callback signature, retry and receiver deduplication verified.
- Revocation stops new ingestion immediately.
- Logs redact secrets and recipient personal data.
- Staging rollback and operational monitoring documented.

## 9. Decisions required before implementation

1. Select the first pilot provider based on actual RABTA Vendor demand and available test stores.
2. Approve the RABTA delivery billing model for e-commerce-originated orders.
3. Confirm vendor account eligibility rules, keeping contact verification distinct from overall business approval.
4. Approve recipient-data minimization and retention rules.
5. Confirm the canonical pickup-location model for multi-location stores.
6. Approve which order status in each provider is eligible to request delivery.
7. Confirm whether outbound store callbacks are enabled for the pilot and what minimum delivery status fields they may contain.

No decision above is silently assumed by this specification.

## Implemented shared signature primitives

The isolated gateway branch now includes:
- `supabase/functions/_shared/ecommerce-signature.mjs`: RABTA custom API HMAC-SHA256 over the exact UTF-8 bytes of `timestamp.nonce.rawBody`, a five-minute default clock-skew window, nonce syntax validation and WebCrypto signature verification.
- `supabase/functions/_shared/provider-webhook-signatures.mjs`: raw-body HMAC-SHA256/base64 verification helpers for Shopify's `X-Shopify-Hmac-Sha256` and WooCommerce's `X-WC-Webhook-Signature`.

Both helpers reject malformed signatures and short secrets. Unit tests cover valid signatures, altered payloads, wrong secrets, malformed headers and expired timestamps. These are reusable security primitives only: no provider webhook endpoint, connection lookup, durable replay store or live webhook subscription has been enabled yet.

- `supabase/functions/_shared/ecommerce-request-validation.mjs`: strict provider-neutral request validator aligned to the OpenAPI contract. It rejects unknown properties, explicit nulls, invalid contacts/addresses/coordinates/date windows, and caller-supplied RABTA-controlled fields such as price, paid/payment state, rider ID, dispatch state, vendor identity and RABTA order numbers. It returns only normalized allow-listed fields.
- `tests/unit/ecommerceRequestValidation.test.mjs`: validates normal requests and rejects privilege-bearing fields, malformed data, invalid windows and nulls.
