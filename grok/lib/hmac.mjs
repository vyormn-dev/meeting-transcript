import crypto from "node:crypto";

/**
 * Sign dashboard callback: HMAC-SHA256 hex of `${timestamp}.${rawBody}`.
 */
export function signCallback(secret, timestamp, payload) {
  const { rawBody: _a, signature: _b, ...rest } = payload;
  const body = { ...rest };
  if (!body.timestamp) body.timestamp = timestamp || new Date().toISOString();
  const rawBody = JSON.stringify(body);
  const signature = crypto
    .createHmac("sha256", secret)
    .update(`${body.timestamp}.${rawBody}`)
    .digest("hex");
  return { rawBody, signature, timestamp: body.timestamp, payload: body };
}

export function uuidv4() {
  return crypto.randomUUID();
}
