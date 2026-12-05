const encoder = new TextEncoder();

function decodeBase64Signature(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9+/]{43}=$/.test(value)) return null;
  try {
    const decoded = atob(value);
    if (decoded.length !== 32) return null;
    return Uint8Array.from(decoded, character => character.charCodeAt(0));
  } catch {
    return null;
  }
}

async function verifyRawBodyHmacBase64(secret, rawBody, signature) {
  if (typeof secret !== "string" || encoder.encode(secret).byteLength < 32) return false;
  if (typeof rawBody !== "string") return false;
  const signatureBytes = decodeBase64Signature(signature);
  if (!signatureBytes) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  return crypto.subtle.verify("HMAC", key, signatureBytes, encoder.encode(rawBody));
}

// Shopify's X-Shopify-Hmac-Sha256 header signs the exact raw webhook body.
export async function verifyShopifyWebhookSignature({ appSecret, rawBody, headerValue }) {
  return verifyRawBodyHmacBase64(appSecret, rawBody, headerValue);
}

// WooCommerce's X-WC-Webhook-Signature header signs the exact raw webhook body.
export async function verifyWooCommerceWebhookSignature({ webhookSecret, rawBody, headerValue }) {
  return verifyRawBodyHmacBase64(webhookSecret, rawBody, headerValue);
}
