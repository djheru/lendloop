/**
 * Connects the n8n stack to the Convex deployment.
 *
 * 1. Creates `n8n/.env` from `n8n/.env.example` with new random secrets, if
 *    the file does not exist.
 * 2. Copies the two shared secrets and the n8n webhook URL to the Convex
 *    deployment.
 *
 * Run with `npm run setup:automation` while `npx convex dev` is running, then
 * start the stack with `docker compose up -d`. The script is safe to run
 * again: it keeps an existing `n8n/.env`. It prints no secret, and it passes
 * the secrets to the Convex CLI on standard input, not on the command line.
 *
 * It is for a development setup. It stops if the environment points at a
 * production deployment. `infra/` connects n8n on AWS to Convex.
 *
 *   npm run setup:automation -- --webhook-url=https://n8n.example.com/webhook/lendloop/loan-events
 */
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { describeTarget, refusal } from "./support/deployment-target.mts";

const N8N_ENV_FILE = "n8n/.env";
const N8N_ENV_EXAMPLE = "n8n/.env.example";
const APP_ENV_FILE = ".env.local";
const PRIVATE_FILE_MODE = 0o600;
const SECRET_BYTES = 32;
const MIN_SECRET_LENGTH = 32;
const PLACEHOLDER_PATTERN = /^replace-/;
const DEFAULT_WEBHOOK_URL = "http://localhost:5678/webhook/lendloop/loan-events";
const WEBHOOK_URL_FLAG = "--webhook-url=";
const DOCKER_HOST_NAME = "host.docker.internal";
const LOOPBACK_HOSTS = ["127.0.0.1", "localhost"];

/** A fresh value for each of these when the script creates `n8n/.env`. */
const GENERATED_SECRETS = ["N8N_ENCRYPTION_KEY", "LENDLOOP_WEBHOOK_SECRET", "LENDLOOP_API_SECRET"] as const;

/** The secrets that Convex and n8n must share. */
const SHARED_SECRETS = ["LENDLOOP_WEBHOOK_SECRET", "LENDLOOP_API_SECRET"] as const;

const fail = (message: string): never => {
  console.error(`setup-automation: ${message}`);
  process.exit(1);
};

const parseEnv = (text: string): Map<string, string> => {
  const entries = new Map<string, string>();
  for (const line of text.split("\n")) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (match) entries.set(match[1], match[2]);
  }
  return entries;
};

const setLine = (text: string, name: string, value: string): string =>
  text.replace(new RegExp(`^${name}=.*$`, "m"), `${name}=${value}`);

/** The Convex site URL as the n8n container reaches it. */
const apiBaseUrlForDocker = (): string | null => {
  if (!existsSync(APP_ENV_FILE)) return null;
  const siteUrl = parseEnv(readFileSync(APP_ENV_FILE, "utf8")).get("NEXT_PUBLIC_CONVEX_SITE_URL");
  if (!siteUrl || !URL.canParse(siteUrl)) return null;

  const url = new URL(siteUrl);
  if (LOOPBACK_HOSTS.includes(url.hostname)) url.hostname = DOCKER_HOST_NAME;
  return url.origin;
};

const createN8nEnv = (): void => {
  if (!existsSync(N8N_ENV_EXAMPLE))
    fail(`${N8N_ENV_EXAMPLE} does not exist. Run this script from the repository root.`);

  let text = readFileSync(N8N_ENV_EXAMPLE, "utf8");
  for (const name of GENERATED_SECRETS) {
    text = setLine(text, name, randomBytes(SECRET_BYTES).toString("hex"));
  }
  const apiBaseUrl = apiBaseUrlForDocker();
  if (apiBaseUrl !== null) text = setLine(text, "LENDLOOP_API_BASE_URL", apiBaseUrl);

  writeFileSync(N8N_ENV_FILE, text, { mode: PRIVATE_FILE_MODE });
  console.info(`Created ${N8N_ENV_FILE} with new secrets.`);
};

const readSharedSecrets = (): Map<string, string> => {
  const env = parseEnv(readFileSync(N8N_ENV_FILE, "utf8"));
  const shared = new Map<string, string>();

  for (const name of SHARED_SECRETS) {
    const value = env.get(name) ?? "";
    if (value === "" || PLACEHOLDER_PATTERN.test(value)) fail(`${name} in ${N8N_ENV_FILE} is not set.`);
    if (value.length < MIN_SECRET_LENGTH)
      fail(`${name} in ${N8N_ENV_FILE} is shorter than ${MIN_SECRET_LENGTH} characters.`);
    shared.set(name, value);
  }
  if (shared.get("LENDLOOP_WEBHOOK_SECRET") === shared.get("LENDLOOP_API_SECRET")) {
    fail("LENDLOOP_WEBHOOK_SECRET and LENDLOOP_API_SECRET must be different.");
  }
  return shared;
};

const webhookUrl = (): string => {
  const flag = process.argv.find((argument) => argument.startsWith(WEBHOOK_URL_FLAG));
  const url = flag ? flag.slice(WEBHOOK_URL_FLAG.length) : DEFAULT_WEBHOOK_URL;
  if (!URL.canParse(url)) fail(`"${url}" is not a URL.`);
  return url;
};

const setConvexEnv = (variables: Map<string, string>): void => {
  const input = [...variables].map(([name, value]) => `${name}=${value}\n`).join("");
  try {
    execFileSync("npx", ["convex", "env", "set", "--force"], { input, stdio: ["pipe", "ignore", "pipe"] });
  } catch {
    fail("Could not set the variables on the Convex deployment. Is `npx convex dev` running?");
  }
};

const main = (): void => {
  // The Convex CLI reads this file too. Values of the shell stay as they are.
  if (existsSync(APP_ENV_FILE)) process.loadEnvFile(APP_ENV_FILE);
  const stop = refusal(process.env);
  if (stop !== null) fail(stop);
  console.info(describeTarget(process.env));

  if (existsSync(N8N_ENV_FILE)) {
    console.info(`${N8N_ENV_FILE} exists. Its secrets are kept.`);
  } else {
    createN8nEnv();
  }
  // Also for a file that a person copied from the example by hand.
  chmodSync(N8N_ENV_FILE, PRIVATE_FILE_MODE);

  const url = webhookUrl();
  setConvexEnv(new Map([...readSharedSecrets(), ["N8N_WEBHOOK_URL", url]]));

  console.info("Convex has LENDLOOP_WEBHOOK_SECRET, LENDLOOP_API_SECRET, and N8N_WEBHOOK_URL.");
  console.info(`Convex sends loan events to ${url}`);
  console.info("Next: docker compose up -d");
};

main();
