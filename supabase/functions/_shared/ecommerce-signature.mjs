const encoder = new TextEncoder();
const NONCE_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;
const SIGNATURE_PATTERN = /^sha256=([a-f0-9]{64})$/i;

function hexToBytes(hex) {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function bytesToHex(bytes) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function buildEcommerceSigningPayload(timestamp, nonce, rawBody) {
  if (typeof timestamp !== "string" || !/^[0-9]{1,12}$/.test(timestamp)) {
    throw new TypeError("Timestamp must be a Unix-seconds decimal string.");
  }
  if (typeof nonce !== "string" || !NONCE_PATTERN.test(nonce)) {
    throw new TypeError("Nonce must be 16–128 URL-safe characters.");
  }
  if (typeof rawBody !== "string") {
    throw new TypeError("The exact raw request body must be a string.");
  }
  return encoder.encode(`${timestamp}.${nonce}.${rawBody}`);
}

export async function createEcommerceRequestSignature(secret, timestamp, nonce, rawBody) {
  if (typeof secret !== "string" || encoder.encode(secret).byteLength < 32) {
    throw new TypeError("HMAC secret must contain at least 32 UTF-8 bytes.");
  }
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    buildEcommerceSigningPayload(timestamp, nonce, rawBody),
  );
  return `sha256=${bytesToHex(new Uint8Array(signature))}`;
}

export async function verifyEcommerceRequestSignature({
  secret,
  timestamp,
  nonce,
  rawBody,
  signature,
  nowSeconds = Math.floor(Date.now() / 1000),
  maxClockSkewSeconds = 300,
}) {
  if (typeof secret !== "string" || encoder.encode(secret).byteLength < 32) return false;
  if (!Number.isSafeInteger(nowSeconds) || !Number.isSafeInteger(maxClockSkewSeconds) || maxClockSkewSeconds < 1) return false;
  if (typeof timestamp !== "string" || !/^[0-9]{1,12}$/.test(timestamp)) return false;
  const timestampSeconds = Number(timestamp);
  if (!Number.isSafeInteger(timestampSeconds) || Math.abs(nowSeconds - timestampSeconds) > maxClockSkewSeconds) return false;
  if (typeof nonce !== "string" || !NONCE_PATTERN.test(nonce)) return false;
  if (typeof rawBody !== "string") return false;
  if (typeof signature !== "string") return false;
  const match = SIGNATURE_PATTERN.exec(signature);
  if (!match) return false;

  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  return crypto.subtle.verify(
    "HMAC",
    key,
    hexToBytes(match[1]),
    buildEcommerceSigningPayload(timestamp, nonce, rawBody),
  );
}
