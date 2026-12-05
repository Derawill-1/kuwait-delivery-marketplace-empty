# RABTA E-commerce Connector Conformance Test Plan
**Status:** Test specification — not yet executed  
**Workstream:** `rabta/ecommerce-gateway-foundation`

## 1. Contract and validation
- Accept a valid normalized order from each supported provider.
- Reject missing recipient contact, pickup/dropoff, category, external order ID or connection identity.
- Reject unsupported package categories and malformed coordinates.
- Reject client-supplied RABTA price, payment-settled flag, rider assignment, dispatch status or RABTA order reference.
- Confirm external references do not replace RABTA global/vendor-local order references.
- Confirm recipient information is attached only to the delivery record and does not create a consumer profile.

## 2. Authentication and provider verification
- Valid Shopify HMAC over exact raw body is accepted.
- Invalid Shopify HMAC, altered body, wrong store domain and stale/replayed event are rejected.
- Valid WooCommerce signature is accepted; invalid signature and wrong configured store are rejected.
- Adobe Commerce adapter accepts only its configured authenticated event/polling mechanism.
- Custom connector rejects unsigned requests, invalid timestamps, reused nonce/event IDs and wrong connection credentials.
- Disconnected, suspended, revoked or globally disabled connections cannot create new delivery requests.

## 3. Idempotency and concurrency
- Same idempotency key + same body returns the original result.
- Same key + different body returns 409.
- Same external order submitted with a different idempotency key does not create a second delivery.
- Duplicate provider event IDs are ignored safely.
- Two concurrent requests for the same external order create exactly one delivery.
- A provider retry after timeout returns the original result.
- A transient failure before transaction commit leaves no partial order/link/idempotency state.

## 4. Pricing, payment and dispatch
- Server computes serviceability and delivery price; client-supplied prices are ignored/rejected.
- A store's retail checkout status alone cannot settle RABTA's delivery charge.
- Invalid payment signature, wrong amount, wrong currency, wrong vendor/order reference and expired payment intent are rejected.
- Duplicate payment callbacks do not double-settle.
- Order cannot become dispatch-eligible before authoritative RABTA payment confirmation.
- Refund, cancellation, chargeback and return scenarios reconcile with the existing RABTA financial ledger.
- No upfront API wallet top-up route is enabled by connector implementation.

## 5. Outbound webhook delivery
- Event payload includes stable event ID, schema version, timestamp and correct RABTA/external references.
- Signature verifies against exact payload bytes and timestamp.
- Receiver timeout, 429, 5xx and network failure trigger bounded retry with backoff.
- 4xx permanent failures move to a visible terminal/dead-letter state according to policy.
- Duplicate outbound delivery is safe for receivers.
- Rotated/revoked webhook secrets behave as documented.
- Redirects, private IPs, loopback, link-local, DNS rebinding and non-HTTPS destinations are blocked.

## 6. Privacy and authorization
- Vendor A cannot read or mutate Vendor B's store connection, events, orders or webhook history.
- Staff without required permissions cannot inspect secrets or change integration status.
- Service-role credentials never appear in browser/mobile bundles, responses or logs.
- Logs redact recipient contact/address, access tokens, API keys and payment data.
- Disconnecting a store stops future ingestion but preserves delivery, financial and audit history.
- Data retention and deletion follow the approved legal and business policy.

## 7. Operational readiness
- Admin can identify stale connections, failing events and retry backlog without seeing secrets.
- Global pause blocks new integration intake but does not interrupt active deliveries.
- Per-connection pause/revoke is audited.
- Metrics cover accepted/rejected events, duplicate suppression, processing latency, webhook success, retry backlog and payment failures.
- Alerts exist for sustained processing failures and payment reconciliation mismatches.
- Staging rollback disables intake without deleting records or changing existing delivery state.

## 8. Provider acceptance scenarios
### Shopify
Install/connect a test store, create an eligible order, receive the signed event, create one RABTA delivery after billing checks, then send delivery status events back. Cancel the store order and verify the RABTA cancellation policy.

### WooCommerce
Configure a test webhook and REST credential, verify signature, ingest an order, replay the same event, then confirm exactly one RABTA delivery. Reconcile a missed webhook through authenticated polling if enabled.

### Adobe Commerce / Magento
Test against the actual supported version. Prove event authenticity or polling cursor integrity, duplicate handling, cancellation reconciliation and credential revocation. Do not claim universal support across all versions from one test.

### Custom API
Use the OpenAPI example client, valid HMAC, timestamp and nonce. Test replay, credential rotation, rate limiting, idempotency and outbound webhook verification.

## Exit criteria
A connector is not production-ready until all applicable tests pass in staging, the billing owner has approved the commercial flow, security review is signed off, and rollback/monitoring are operational. Documentation-only completion does not count as connector implementation.
