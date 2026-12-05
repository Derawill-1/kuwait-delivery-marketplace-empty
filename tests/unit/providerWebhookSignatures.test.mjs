import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  verifyShopifyWebhookSignature,
  verifyWooCommerceWebhookSignature,
} from "../../supabase/functions/_shared/provider-webhook-signatures.mjs";

const secret = "rabta-provider-webhook-secret-with-32-bytes-minimum";
const rawBody = '{"id":987654321,"topic":"orders/create","total_price":"25.00"}';
const signature = createHmac("sha256", secret).update(rawBody, "utf8").digest("base64");

test("verifies Shopify raw-body HMAC signature", async () => {
  assert.equal(await verifyShopifyWebhookSignature({
    appSecret: secret, rawBody, headerValue: signature,
  }), true);
});

test("verifies WooCommerce raw-body HMAC signature", async () => {
  assert.equal(await verifyWooCommerceWebhookSignature({
    webhookSecret: secret, rawBody, headerValue: signature,
  }), true);
});

test("rejects webhook body changes and wrong secrets", async () => {
  assert.equal(await verifyShopifyWebhookSignature({
    appSecret: secret, rawBody: rawBody + " ", headerValue: signature,
  }), false);
  assert.equal(await verifyWooCommerceWebhookSignature({
    webhookSecret: "different-provider-secret-with-at-least-32-bytes", rawBody, headerValue: signature,
  }), false);
});

test("rejects malformed base64, short secrets and missing raw bodies", async () => {
  assert.equal(await verifyShopifyWebhookSignature({
    appSecret: secret, rawBody, headerValue: "not-a-signature",
  }), false);
  assert.equal(await verifyWooCommerceWebhookSignature({
    webhookSecret: "short", rawBody, headerValue: signature,
  }), false);
  assert.equal(await verifyShopifyWebhookSignature({
    appSecret: secret, rawBody: null, headerValue: signature,
  }), false);
});
