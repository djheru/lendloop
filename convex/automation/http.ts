import { z } from "zod";
import { internal } from "../_generated/api";
import type { ActionCtx } from "../_generated/server";
import { env, httpAction } from "../_generated/server";
import { REPORTABLE_STATUSES } from "../../shared/notifications";
import { apiSigningString, SIGNATURE_HEADER, TIMESTAMP_HEADER, usableSecret, verify } from "../lib/signature";

/**
 * The HTTP API that n8n calls. See `docs/automation-contract.md`.
 *
 * An HTTP action is open to the internet, so every route goes through
 * `signedRoute`: it checks the HMAC signature over the raw body before the
 * body is parsed or the database is touched.
 */

/** No request of this API needs more. */
export const MAX_BODY_BYTES = 16_384;

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

interface VerifiedRequest {
  rawBody: string;
  /** The timestamp that the caller signed, in milliseconds. */
  signedAt: number;
}

type SignedHandler = (ctx: ActionCtx, request: VerifiedRequest) => Promise<Response>;

const tooLarge = (): Response => json(413, { error: "payload_too_large" });

const signedRoute = (handler: SignedHandler) =>
  httpAction(async (ctx, request) => {
    const { pathname } = new URL(request.url);

    const secret = usableSecret(env.LENDLOOP_API_SECRET);
    if (secret === null) {
      console.error("LENDLOOP_API_SECRET is not set or is too short. The automation API is closed.", {
        pathname,
      });
      return json(503, { error: "automation_not_configured" });
    }

    // Refuse a large body by its declared size, before reading it. The size
    // is checked again after the read, because the header can be absent or wrong.
    if (Number(request.headers.get("content-length")) > MAX_BODY_BYTES) return tooLarge();
    const rawBody = await request.text();
    if (new TextEncoder().encode(rawBody).length > MAX_BODY_BYTES) return tooLarge();

    const timestampHeader = request.headers.get(TIMESTAMP_HEADER);
    const verdict = await verify({
      secret,
      timestampHeader,
      signatureHeader: request.headers.get(SIGNATURE_HEADER),
      signingString: (timestamp) =>
        apiSigningString({ timestamp, method: request.method, path: pathname, rawBody }),
      now: Date.now(),
    });
    if (!verdict.ok) {
      console.warn("Rejected an automation request", { pathname, reason: verdict.reason });
      return json(401, { error: "invalid_signature" });
    }

    return await handler(ctx, { rawBody, signedAt: Number(timestampHeader) });
  });

type ParsedBody<T> = { ok: true; data: T } | { ok: false; response: Response };

/** Parses and validates a JSON body. A failure names the field path of each issue. */
const parseBody = <T>(schema: z.ZodType<T>, rawBody: string): ParsedBody<T> => {
  let candidate: unknown;
  try {
    candidate = JSON.parse(rawBody);
  } catch {
    const issues = [{ path: "", message: "The body is not JSON." }];
    return { ok: false, response: json(400, { error: "invalid_request", issues }) };
  }

  const result = schema.safeParse(candidate);
  if (result.success) return { ok: true, data: result.data };

  const issues = result.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message }));
  return { ok: false, response: json(400, { error: "invalid_request", issues }) };
};

const reportSchema = z.strictObject({
  key: z.string().min(1).max(200),
  status: z.enum(REPORTABLE_STATUSES),
  error: z.string().max(300).optional(),
});

const errorSchema = z.strictObject({
  executionId: z.string().min(1).max(100),
  workflowName: z.string().min(1).max(120),
  nodeName: z.string().min(1).max(120).optional(),
  message: z.string().min(1).max(5000),
});

/** `GET /automation/v1/overdue-loans` */
export const overdueLoans = signedRoute(async (ctx) => {
  const result = await ctx.runMutation(internal.automation.inbound.prepareReminders, {});
  return json(200, result);
});

/** `POST /automation/v1/notifications` */
export const reportNotification = signedRoute(async (ctx, { rawBody, signedAt }) => {
  const body = parseBody(reportSchema, rawBody);
  if (!body.ok) return body.response;

  const result = await ctx.runMutation(internal.automation.inbound.report, {
    ...body.data,
    reportedAt: signedAt,
  });
  if (!result.found) return json(404, { error: "unknown_key" });
  return json(200, { accepted: result.accepted, status: result.status });
});

/** `POST /automation/v1/errors` */
export const reportError = signedRoute(async (ctx, { rawBody }) => {
  const body = parseBody(errorSchema, rawBody);
  if (!body.ok) return body.response;

  const result = await ctx.runMutation(internal.automation.inbound.recordError, body.data);
  return json(200, result);
});
