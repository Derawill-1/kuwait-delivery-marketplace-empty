import test from "node:test";
import assert from "node:assert/strict";
import {
  buildEcommerceSigningPayload,
  createEcommerceRequestSignature,
  verifyEcommerceRequestSignature,
} from "../../supabase/functions/_shared/ecommerce-signature.mjs";

const secret = "rabta-test-signing-secret-with-at-least-32-bytes";
const timestamp = "1796500000";
const nonce = "nonce_0123456789abcdef";
const rawBody = '{ "event":"delivery.requested", "order":{"id":"store-123"} }';

test("signing payload preserves the exact raw body bytes", () => {
  const payload = buildEcommerceSigningPayload(timestamp, nonce, rawBody);
  assert.equal(new TextDecoder().decode(payload), `${timestamp}.${nonce}.${rawBody}`);
});

test("accepts a valid SHA-256 HMAC request signature inside the clock window", async () => {
  const signature = await createEcommerceRequestSignature(secret, timestamp, nonce, rawBody);
  assert.match(signature, /^sha256=[a-f0-9]{64}$/);
  assert.equal(await verifyEcommerceRequestSignature({
    secret, timestamp, nonce, rawBody, signature, nowSeconds: Number(timestamp) + 30,
  }), true);
});

test("rejects a body changed after the signature was calculated", async () => {
  const signature = await createEcommerceRequestSignature(secret, timestamp, nonce, rawBody);
  assert.equal(await verifyEcommerceRequestSignature({
    secret, timestamp, nonce, rawBody: rawBody + " ", signature, nowSeconds: Number(timestamp),
  }), false);
});

test("rejects timestamps outside the allowed clock-skew window", async () => {
  const signature = await createEcommerceRequestSignature(secret, timestamp, nonce, rawBody);
  assert.equal(await verifyEcommerceRequestSignature({
    secret, timestamp, nonce, rawBody, signature, nowSeconds: Number(timestamp) + 301,
  }), false);
});

test("rejects malformed nonces, timestamps and signature encodings", async () => {
  const signature = await createEcommerceRequestSignature(secret, timestamp, nonce, rawBody);
  assert.equal(await verifyEcommerceRequestSignature({
    secret, timestamp, nonce: "short", rawBody, signature, nowSeconds: Number(timestamp),
  }), false);
  assert.equal(await verifyEcommerceRequestSignature({
    secret, timestamp: "not-a-time", nonce, rawBody, signature, nowSeconds: Number(timestamp),
  }), false);
  assert.equal(await verifyEcommerceRequestSignature({
    secret, timestamp, nonce, rawBody, signature: "sha256=xyz", nowSeconds: Number(timestamp),
  }), false);
});

test("rejects secrets shorter than 32 UTF-8 bytes", async () => {
  assert.equal(await verifyEcommerceRequestSignature({
    secret: "too-short", timestamp, nonce, rawBody, signature: "sha256=" + "0".repeat(64),
    nowSeconds: Number(timestamp),
  }), false);
  await assert.rejects(
    createEcommerceRequestSignature("too-short", timestamp, nonce, rawBody),
    /at least 32 UTF-8 bytes/,
  );
});
