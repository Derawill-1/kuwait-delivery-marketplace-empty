const PROVIDERS = new Set(["shopify", "woocommerce", "adobe_commerce", "custom"]);
const RESERVED_FIELDS = new Set([
  "paid", "price", "amount", "payment_status", "rider_id", "rider_user_id",
  "dispatch_status", "rabta_order_number", "order_number", "vendor_id",
  "vendor_user_id", "api_integration_vendor_user_id", "rider_pay",
  "platform_fee", "rabta_service_fee", "source_channel",
]);

export class DeliveryRequestValidationError extends Error {
  constructor(path, message, code = "INVALID_DELIVERY_REQUEST") {
    super(`${path}: ${message}`);
    this.name = "DeliveryRequestValidationError";
    this.path = path;
    this.code = code;
  }
}

function objectAt(value, path) {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) {
    throw new DeliveryRequestValidationError(path, "must be a JSON object");
  }
  return value;
}

function allowedKeys(value, allowed, path) {
  for (const key of Object.keys(value)) {
    if (RESERVED_FIELDS.has(key)) {
      throw new DeliveryRequestValidationError(`${path}.${key}`, "is controlled by RABTA and cannot be supplied by a store", "SERVER_CONTROLLED_FIELD");
    }
    if (!allowed.has(key)) {
      throw new DeliveryRequestValidationError(`${path}.${key}`, "is not an allowed field");
    }
  }
}

function stringField(value, path, { required = false, min = 0, max = 1000 } = {}) {
  if (value === undefined) {
    if (required) throw new DeliveryRequestValidationError(path, "is required");
    return undefined;
  }
  if (value === null) throw new DeliveryRequestValidationError(path, "must not be null");
  if (typeof value !== "string") throw new DeliveryRequestValidationError(path, "must be text");
  const normalized = value.trim();
  if (required && normalized.length < Math.max(1, min)) throw new DeliveryRequestValidationError(path, "must not be empty");
  if (normalized.length < min || normalized.length > max) throw new DeliveryRequestValidationError(path, `must be between ${min} and ${max} characters`);
  return normalized;
}

function dateTimeField(value, path) {
  const text = stringField(value, path, { required: true, min: 20, max: 40 });
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(text) || !Number.isFinite(Date.parse(text))) {
    throw new DeliveryRequestValidationError(path, "must be an RFC 3339 date-time");
  }
  return text;
}

function coordinate(value, path, min, max) {
  if (value === undefined) return undefined;
  if (value === null) throw new DeliveryRequestValidationError(path, "must not be null");
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    throw new DeliveryRequestValidationError(path, `must be a number between ${min} and ${max}`);
  }
  return value;
}

function location(value, path, contactRequired) {
  const v = objectAt(value, path);
  const keys = contactRequired
    ? new Set(["address", "latitude", "longitude", "address_reference", "contact_name", "phone"])
    : new Set(["address", "latitude", "longitude", "address_reference"]);
  allowedKeys(v, keys, path);
  const result = {
    address: stringField(v.address, `${path}.address`, { required: true, min: 5, max: 1000 }),
  };
  const latitude = coordinate(v.latitude, `${path}.latitude`, -90, 90);
  const longitude = coordinate(v.longitude, `${path}.longitude`, -180, 180);
  const addressReference = stringField(v.address_reference, `${path}.address_reference`, { max: 200 });
  if (latitude !== undefined) result.latitude = latitude;
  if (longitude !== undefined) result.longitude = longitude;
  if (addressReference !== undefined) result.address_reference = addressReference;
  if (contactRequired) {
    result.contact_name = stringField(v.contact_name, `${path}.contact_name`, { required: true, min: 1, max: 160 });
    result.phone = stringField(v.phone, `${path}.phone`, { required: true, min: 6, max: 32 });
  }
  return result;
}

export function validateDeliveryRequest(input) {
  const v = objectAt(input, "request");
  allowedKeys(v, new Set(["source", "recipient", "pickup", "dropoff", "package", "delivery_instructions", "requested_window", "merchant_reference"]), "request");

  const source = objectAt(v.source, "source");
  allowedKeys(source, new Set(["provider", "external_store_id", "external_order_id", "event_id", "occurred_at"]), "source");
  if (!PROVIDERS.has(source.provider)) throw new DeliveryRequestValidationError("source.provider", "is not a supported provider");
  const sourceResult = {
    provider: source.provider,
    external_store_id: stringField(source.external_store_id, "source.external_store_id", { required: true, min: 1, max: 200 }),
    external_order_id: stringField(source.external_order_id, "source.external_order_id", { required: true, min: 1, max: 200 }),
    occurred_at: dateTimeField(source.occurred_at, "source.occurred_at"),
  };
  const eventId = stringField(source.event_id, "source.event_id", { max: 200 });
  if (eventId !== undefined) sourceResult.event_id = eventId;

  const recipient = objectAt(v.recipient, "recipient");
  allowedKeys(recipient, new Set(["name", "phone"]), "recipient");
  const recipientResult = {
    name: stringField(recipient.name, "recipient.name", { required: true, min: 1, max: 160 }),
    phone: stringField(recipient.phone, "recipient.phone", { required: true, min: 6, max: 32 }),
  };

  const packageValue = objectAt(v.package, "package");
  allowedKeys(packageValue, new Set(["category", "description"]), "package");
  const packageResult = {
    category: stringField(packageValue.category, "package.category", { required: true, min: 1, max: 80 }),
  };
  const packageDescription = stringField(packageValue.description, "package.description", { max: 500 });
  if (packageDescription !== undefined) packageResult.description = packageDescription;

  const result = {
    source: sourceResult,
    recipient: recipientResult,
    pickup: location(v.pickup, "pickup", true),
    dropoff: location(v.dropoff, "dropoff", false),
    package: packageResult,
  };

  const instructions = stringField(v.delivery_instructions, "delivery_instructions", { max: 1000 });
  if (instructions !== undefined) result.delivery_instructions = instructions;

  if (v.requested_window !== undefined) {
    const windowValue = objectAt(v.requested_window, "requested_window");
    allowedKeys(windowValue, new Set(["starts_at", "ends_at"]), "requested_window");
    const windowResult = {};
    if (windowValue.starts_at !== undefined) windowResult.starts_at = dateTimeField(windowValue.starts_at, "requested_window.starts_at");
    if (windowValue.ends_at !== undefined) windowResult.ends_at = dateTimeField(windowValue.ends_at, "requested_window.ends_at");
    if (windowResult.starts_at && windowResult.ends_at && Date.parse(windowResult.starts_at) >= Date.parse(windowResult.ends_at)) {
      throw new DeliveryRequestValidationError("requested_window", "starts_at must be earlier than ends_at");
    }
    result.requested_window = windowResult;
  }

  const merchantReference = stringField(v.merchant_reference, "merchant_reference", { max: 200 });
  if (merchantReference !== undefined) result.merchant_reference = merchantReference;
  return result;
}
