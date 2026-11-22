/**
 * HMAC-SHA256 request signatures for the n8n integration.
 * The rules are in `docs/automation-contract.md`.
 *
 * This module uses Web Crypto, which the default Convex runtime provides.
 * `crypto.subtle.verify` compares in constant time.
 */

export const TIMESTAMP_HEADER = "x-lendloop-timestamp";
export const SIGNATURE_HEADER = "x-lendloop-signature";
export const SIGNATURE_VERSION = "v1";

/** A request older or newer than this is rejected. It limits replay. */
export const TIMESTAMP_TOLERANCE_MS = 300_000;

/** A shorter secret is treated as "not configured". */
export const MIN_SECRET_LENGTH = 32;

const TIMESTAMP_PATTERN = /^\d{1,16}$/;
const SIGNATURE_PATTERN = /^v1=([0-9a-f]{64})$/;
const HEX_RADIX = 16;
const HEX_CHARS_PER_BYTE = 2;

const encoder = new TextEncoder();

const importKey = (secret: string, usage: "sign" | "verify"): Promise<CryptoKey> =>
  crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [usage]);

const toHex = (buffer: ArrayBuffer): string =>
  [...new Uint8Array(buffer)]
    .map((byte) => byte.toString(HEX_RADIX).padStart(HEX_CHARS_PER_BYTE, "0"))
    .join("");

const fromHex = (hex: string): Uint8Array<ArrayBuffer> => {
  const bytes = new Uint8Array(hex.length / HEX_CHARS_PER_BYTE);
  for (let index = 0; index < bytes.length; index += 1) {
    const start = index * HEX_CHARS_PER_BYTE;
    bytes[index] = parseInt(hex.slice(start, start + HEX_CHARS_PER_BYTE), HEX_RADIX);
  }
  return bytes;
};

/** Returns the secret if it is strong enough to use, otherwise `null`. */
export const usableSecret = (secret: string | undefined): string | null =>
  secret !== undefined && secret.length >= MIN_SECRET_LENGTH ? secret : null;

/** The string that Convex signs for a webhook to n8n. */
export const webhookSigningString = (timestamp: string, rawBody: string): string => `${timestamp}.${rawBody}`;

export interface ApiSigningInput {
  timestamp: string;
  method: string;
  path: string;
  rawBody: string;
}

/**
 * The string that n8n signs for a call into Convex. The method and the path
 * are part of it, so a signature for one endpoint is not valid for another.
 */
export const apiSigningString = ({ timestamp, method, path, rawBody }: ApiSigningInput): string =>
  `${timestamp}.${method.toUpperCase()}.${path}.${rawBody}`;

/** Returns the value of the signature header, `v1=<hex>`. */
export const sign = async (secret: string, signingString: string): Promise<string> => {
  const key = await importKey(secret, "sign");
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(signingString));
  return `${SIGNATURE_VERSION}=${toHex(signature)}`;
};

export const SIGNATURE_FAILURES = [
  "missing_headers",
  "malformed_timestamp",
  "stale_timestamp",
  "malformed_signature",
  "signature_mismatch",
] as const;

export type SignatureFailure = (typeof SIGNATURE_FAILURES)[number];

export type SignatureVerdict = { ok: true } | { ok: false; reason: SignatureFailure };

export interface VerifyInput {
  secret: string;
  timestampHeader: string | null;
  signatureHeader: string | null;
  /** Builds the signed string from the timestamp header. */
  signingString: (timestamp: string) => string;
  now: number;
}

export const verify = async ({
  secret,
  timestampHeader,
  signatureHeader,
  signingString,
  now,
}: VerifyInput): Promise<SignatureVerdict> => {
  if (timestampHeader === null || signatureHeader === null) return { ok: false, reason: "missing_headers" };
  if (!TIMESTAMP_PATTERN.test(timestampHeader)) return { ok: false, reason: "malformed_timestamp" };
  if (Math.abs(now - Number(timestampHeader)) > TIMESTAMP_TOLERANCE_MS)
    return { ok: false, reason: "stale_timestamp" };

  const match = SIGNATURE_PATTERN.exec(signatureHeader);
  if (match === null) return { ok: false, reason: "malformed_signature" };

  const key = await importKey(secret, "verify");
  const isValid = await crypto.subtle.verify(
    "HMAC",
    key,
    fromHex(match[1]),
    encoder.encode(signingString(timestampHeader)),
  );
  return isValid ? { ok: true } : { ok: false, reason: "signature_mismatch" };
};
