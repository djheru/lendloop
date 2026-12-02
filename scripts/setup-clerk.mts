/**
 * Connects the Clerk instance in `.env.local` to the Convex deployment.
 *
 * 1. Creates or updates the Clerk JWT template named `convex`.
 * 2. Sets `CLERK_JWT_ISSUER_DOMAIN` on the Convex deployment.
 *
 * Run with `npm run setup:clerk` while `npx convex dev` is running.
 * The script is safe to run again. It prints no secret.
 *
 * It is for a development setup. It stops if the environment points at a
 * production deployment or a Clerk production instance.
 */
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync } from "node:fs";
import { describeTarget, refusal } from "./support/deployment-target.mts";

const ENV_FILE = ".env.local";
const CLERK_API_URL = "https://api.clerk.com/v1";
const TEMPLATE_NAME = "convex";
const PRIVATE_FILE_MODE = 0o600;

/**
 * Convex verifies the token on every call and the client refreshes it before
 * it expires. A short lifetime limits how long a stolen token stays valid.
 */
const TOKEN_LIFETIME_SECONDS = 300;
const ALLOWED_CLOCK_SKEW_SECONDS = 5;

/**
 * Only the claims that `convex/users.ts` reads. `aud` must equal the
 * `applicationID` in `convex/auth.config.ts`.
 */
const TEMPLATE_CLAIMS = {
  aud: "convex",
  name: "{{user.full_name}}",
  given_name: "{{user.first_name}}",
  email: "{{user.primary_email_address}}",
  email_verified: "{{user.email_verified}}",
} as const;

interface JwtTemplate {
  id: string;
  name: string;
}

interface JwtTemplateList {
  data?: JwtTemplate[];
}

const fail = (message: string): never => {
  console.error(`setup-clerk: ${message}`);
  process.exit(1);
};

const requireEnv = (name: string): string =>
  process.env[name] ?? fail(`${name} is missing from ${ENV_FILE}.`);

/** A publishable key is `pk_<env>_<base64 of "host$">`. The host is public. */
const issuerFromPublishableKey = (publishableKey: string): string => {
  const encodedHost = publishableKey.split("_")[2];
  if (!encodedHost) return fail("The Clerk publishable key has an unknown format.");
  const host = Buffer.from(encodedHost, "base64").toString("utf8").replace(/\$$/, "");
  if (!/^[a-z0-9.-]+$/i.test(host)) return fail("The Clerk publishable key has an unknown format.");
  return `https://${host}`;
};

const clerkRequest = async <T,>(secretKey: string, path: string, init?: RequestInit): Promise<T> => {
  const response = await fetch(`${CLERK_API_URL}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${secretKey}`,
      "content-type": "application/json",
      ...init?.headers,
    },
  });
  if (!response.ok) {
    return fail(`Clerk API ${init?.method ?? "GET"} ${path} failed with status ${response.status}.`);
  }
  return (await response.json()) as T;
};

const upsertJwtTemplate = async (secretKey: string): Promise<"created" | "updated"> => {
  const list = await clerkRequest<JwtTemplate[] | JwtTemplateList>(secretKey, "/jwt_templates");
  const templates = Array.isArray(list) ? list : (list.data ?? []);
  const existing = templates.find((template) => template.name === TEMPLATE_NAME);
  const body = JSON.stringify({
    name: TEMPLATE_NAME,
    claims: TEMPLATE_CLAIMS,
    lifetime: TOKEN_LIFETIME_SECONDS,
    allowed_clock_skew: ALLOWED_CLOCK_SKEW_SECONDS,
  });

  if (existing) {
    await clerkRequest<JwtTemplate>(secretKey, `/jwt_templates/${existing.id}`, { method: "PATCH", body });
    return "updated";
  }
  await clerkRequest<JwtTemplate>(secretKey, "/jwt_templates", { method: "POST", body });
  return "created";
};

const setConvexEnv = (name: string, value: string): void => {
  try {
    execFileSync("npx", ["convex", "env", "set", name, value], { stdio: ["ignore", "ignore", "inherit"] });
  } catch {
    fail(`Could not set ${name} on the Convex deployment. Is \`npx convex dev\` running?`);
  }
};

const main = async (): Promise<void> => {
  if (!existsSync(ENV_FILE))
    fail(`${ENV_FILE} does not exist. Run \`npx convex dev\` and \`npx clerk@latest init\` first.`);
  // The file holds the Clerk secret key. Only the owner may read it.
  chmodSync(ENV_FILE, PRIVATE_FILE_MODE);
  process.loadEnvFile(ENV_FILE);

  const stop = refusal(process.env);
  if (stop !== null) fail(stop);
  console.info(describeTarget(process.env));

  const secretKey = requireEnv("CLERK_SECRET_KEY");
  const issuer = issuerFromPublishableKey(requireEnv("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"));

  const outcome = await upsertJwtTemplate(secretKey);
  console.info(`Clerk JWT template "${TEMPLATE_NAME}" ${outcome}.`);

  setConvexEnv("CLERK_JWT_ISSUER_DOMAIN", issuer);
  console.info(`Convex CLERK_JWT_ISSUER_DOMAIN set to ${issuer}.`);
};

await main();
