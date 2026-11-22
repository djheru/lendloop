import { describe, expect, it } from "vitest";
import {
  apiSigningString,
  MIN_SECRET_LENGTH,
  sign,
  TIMESTAMP_TOLERANCE_MS,
  usableSecret,
  verify,
  webhookSigningString,
} from "./signature";
import type { VerifyInput } from "./signature";

const SECRET = "s".repeat(MIN_SECRET_LENGTH);
const NOW = 1_795_000_000_000;
const BODY = '{"key":"abc","status":"claimed"}';

const validInput = async (overrides: Partial<VerifyInput> = {}): Promise<VerifyInput> => {
  const timestamp = String(NOW);
  return {
    secret: SECRET,
    timestampHeader: timestamp,
    signatureHeader: await sign(SECRET, webhookSigningString(timestamp, BODY)),
    signingString: (signedTimestamp) => webhookSigningString(signedTimestamp, BODY),
    now: NOW,
    ...overrides,
  };
};

describe("sign", () => {
  it("matches the HMAC-SHA256 test vector of RFC 4231, case 2", async () => {
    expect(await sign("Jefe", "what do ya want for nothing?")).toBe(
      "v1=5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843",
    );
  });
});

describe("signing strings", () => {
  it("joins the timestamp and the raw body for a webhook", () => {
    expect(webhookSigningString("17", "{}")).toBe("17.{}");
  });

  it("binds the method and the path for an API call", () => {
    expect(
      apiSigningString({ timestamp: "17", method: "post", path: "/automation/v1/errors", rawBody: "{}" }),
    ).toBe("17.POST./automation/v1/errors.{}");
  });
});

describe("usableSecret", () => {
  it("accepts a secret of the minimum length", () => {
    expect(usableSecret(SECRET)).toBe(SECRET);
  });

  it("treats a missing or a short secret as not configured", () => {
    expect(usableSecret(undefined)).toBeNull();
    expect(usableSecret("")).toBeNull();
    expect(usableSecret("s".repeat(MIN_SECRET_LENGTH - 1))).toBeNull();
  });
});

describe("verify", () => {
  it("accepts a request that was signed with the same secret", async () => {
    expect(await verify(await validInput())).toEqual({ ok: true });
  });

  it("accepts a timestamp at the edge of the tolerance, in both directions", async () => {
    expect(await verify(await validInput({ now: NOW + TIMESTAMP_TOLERANCE_MS }))).toEqual({ ok: true });
    expect(await verify(await validInput({ now: NOW - TIMESTAMP_TOLERANCE_MS }))).toEqual({ ok: true });
  });

  it.each([
    ["no timestamp header", { timestampHeader: null }],
    ["no signature header", { signatureHeader: null }],
  ])("rejects %s", async (_label, overrides) => {
    expect(await verify(await validInput(overrides))).toEqual({ ok: false, reason: "missing_headers" });
  });

  it.each(["", "soon", "12.5", "-17", "1e12", "17 "])(
    "rejects the malformed timestamp %j",
    async (timestampHeader) => {
      expect(await verify(await validInput({ timestampHeader }))).toEqual({
        ok: false,
        reason: "malformed_timestamp",
      });
    },
  );

  it("rejects a timestamp outside the tolerance, old or from the future", async () => {
    const stale = { ok: false, reason: "stale_timestamp" };
    expect(await verify(await validInput({ now: NOW + TIMESTAMP_TOLERANCE_MS + 1 }))).toEqual(stale);
    expect(await verify(await validInput({ now: NOW - TIMESTAMP_TOLERANCE_MS - 1 }))).toEqual(stale);
  });

  it.each([
    ["no version", "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"],
    ["another version", "v2=5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"],
    ["a short digest", "v1=5bdcc146"],
    ["upper case hex", "v1=5BDCC146BF60754E6A042426089575C75A003F089D2739839DEC58B964EC3843"],
    ["characters that are not hex", `v1=${"z".repeat(64)}`],
  ])("rejects a signature with %s", async (_label, signatureHeader) => {
    expect(await verify(await validInput({ signatureHeader }))).toEqual({
      ok: false,
      reason: "malformed_signature",
    });
  });

  it("rejects a signature made with another secret", async () => {
    const signatureHeader = await sign(
      "x".repeat(MIN_SECRET_LENGTH),
      webhookSigningString(String(NOW), BODY),
    );
    expect(await verify(await validInput({ signatureHeader }))).toEqual({
      ok: false,
      reason: "signature_mismatch",
    });
  });

  it("rejects a body that changed after it was signed", async () => {
    const input = await validInput({
      signingString: (timestamp) => webhookSigningString(timestamp, `${BODY} `),
    });
    expect(await verify(input)).toEqual({ ok: false, reason: "signature_mismatch" });
  });

  it("rejects a timestamp that changed after it was signed", async () => {
    const input = await validInput({ timestampHeader: String(NOW + 1) });
    expect(await verify(input)).toEqual({ ok: false, reason: "signature_mismatch" });
  });
});
