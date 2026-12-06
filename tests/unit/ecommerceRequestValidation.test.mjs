import test from "node:test";
import assert from "node:assert/strict";
import {
  DeliveryRequestValidationError,
  validateDeliveryRequest,
} from "../../supabase/functions/_shared/ecommerce-request-validation.mjs";

const validRequest = () => ({
  source: {
    provider: "shopify",
    external_store_id: "merchant-store.myshopify.com",
    external_order_id: "gid://shopify/Order/12345",
    event_id: "event-123",
    occurred_at: "2026-12-05T12:30:00Z",
  },
  recipient: { name: "Recipient Name", phone: "+96550000000" },
  pickup: {
    address: "Business pickup, Salmiya, Kuwait",
    contact_name: "Store Contact",
    phone: "+96551111111",
    latitude: 29.335,
    longitude: 48.074,
  },
  dropoff: {
    address: "Recipient address, Hawalli, Kuwait",
    latitude: 29.337,
    longitude: 48.030,
  },
  package: { category: "Retail parcel", description: "One sealed parcel" },
  delivery_instructions: "Call on arrival",
  requested_window: {
    starts_at: "2026-12-06T10:00:00+03:00",
    ends_at: "2026-12-06T12:00:00+03:00",
  },
  merchant_reference: "STORE-12345",
});

test("accepts and normalizes a valid provider-neutral delivery request", () => {
  const parsed = validateDeliveryRequest(validRequest());
  assert.equal(parsed.source.provider, "shopify");
  assert.equal(parsed.source.external_order_id, "gid://shopify/Order/12345");
  assert.equal(parsed.recipient.phone, "+96550000000");
  assert.equal(parsed.pickup.contact_name, "Store Contact");
  assert.equal(parsed.package.category, "Retail parcel");
  assert.equal(parsed.merchant_reference, "STORE-12345");
});

test("rejects caller-controlled price, payment, rider and RABTA order fields", () => {
  for (const field of ["price", "paid", "payment_status", "rider_id", "dispatch_status", "rabta_order_number", "vendor_user_id"]) {
    const request = validRequest();
    request[field] = field === "paid" ? true : "caller-value";
    assert.throws(() => validateDeliveryRequest(request), error =>
      error instanceof DeliveryRequestValidationError && error.code === "SERVER_CONTROLLED_FIELD");
  }
});

test("rejects unexpected fields and privileged fields nested in pickup", () => {
  const unknown = validRequest();
  unknown.customer_account_id = "consumer-profile";
  assert.throws(() => validateDeliveryRequest(unknown), /not an allowed field/);

  const nested = validRequest();
  nested.pickup.vendor_user_id = "attacker";
  assert.throws(() => validateDeliveryRequest(nested), error =>
    error instanceof DeliveryRequestValidationError && error.code === "SERVER_CONTROLLED_FIELD");
});

test("rejects malformed addresses, phone numbers and coordinates", () => {
  const badPhone = validRequest();
  badPhone.recipient.phone = "123";
  assert.throws(() => validateDeliveryRequest(badPhone), /between 6 and 32 characters/);

  const badCoordinate = validRequest();
  badCoordinate.dropoff.latitude = 120;
  assert.throws(() => validateDeliveryRequest(badCoordinate), /between -90 and 90/);

  const badAddress = validRequest();
  badAddress.dropoff.address = "x";
  assert.throws(() => validateDeliveryRequest(badAddress), /between 5 and 1000 characters/);
});

test("rejects invalid or reversed delivery windows", () => {
  const invalid = validRequest();
  invalid.requested_window.starts_at = "tomorrow";
  assert.throws(() => validateDeliveryRequest(invalid), /RFC 3339 date-time/);

  const reversed = validRequest();
  reversed.requested_window.starts_at = "2026-12-06T13:00:00Z";
  reversed.requested_window.ends_at = "2026-12-06T12:00:00Z";
  assert.throws(() => validateDeliveryRequest(reversed), /earlier than ends_at/);
});

test("rejects explicit nulls for optional fields instead of silently dropping them", () => {
  const nullDescription = validRequest();
  nullDescription.package.description = null;
  assert.throws(() => validateDeliveryRequest(nullDescription), /must not be null/);

  const nullCoordinate = validRequest();
  nullCoordinate.dropoff.latitude = null;
  assert.throws(() => validateDeliveryRequest(nullCoordinate), /must not be null/);
});

test("rejects unsupported providers and missing required request fields", () => {
  const unsupported = validRequest();
  unsupported.source.provider = "talabat";
  assert.throws(() => validateDeliveryRequest(unsupported), /not a supported provider/);

  const missing = validRequest();
  delete missing.pickup;
  assert.throws(() => validateDeliveryRequest(missing), /must be a JSON object/);
});
