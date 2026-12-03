import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { expect } from "@playwright/test";

/**
 * Helpers for the automation tests. They need the Docker stack:
 *
 *   npm run setup:automation && docker compose up -d
 */

const N8N_URL = process.env.E2E_N8N_URL ?? "http://localhost:5678";
const MAILPIT_URL = process.env.E2E_MAILPIT_URL ?? "http://localhost:8025";
const N8N_ENV_FILE = "n8n/.env";
const WEBHOOK_PATH = "/webhook/lendloop/loan-events";
const EMAIL_TIMEOUT_MS = 30_000;
const WORKFLOW_TIMEOUT_MS = 120_000;
/** `n8n execute` starts its own task broker. This port keeps it away from the running one. */
const CLI_BROKER_PORT = "5681";

const isUp = async (url: string): Promise<boolean> => {
  try {
    return (await fetch(url, { signal: AbortSignal.timeout(3000) })).ok;
  } catch {
    return false;
  }
};

/** True if n8n and Mailpit answer. The automation tests are skipped otherwise. */
export const isAutomationRunning = async (): Promise<boolean> => {
  const [n8n, mailpit] = await Promise.all([isUp(`${N8N_URL}/healthz`), isUp(`${MAILPIT_URL}/api/v1/info`)]);
  return n8n && mailpit && existsSync(N8N_ENV_FILE);
};

export interface Email {
  to: string;
  subject: string;
  text: string;
}

interface MailpitSummary {
  ID: string;
  Subject: string;
  To: Array<{ Address: string }>;
}

interface MailpitSearch {
  /** One page of the matches, newest first. */
  messages: MailpitSummary[];
  /** The number of all matches, also those that are not on this page. */
  messages_count: number;
}

const searchEmails = async (to: string, subjectPart: string): Promise<MailpitSearch> => {
  const query = encodeURIComponent(`to:"${to}" subject:"${subjectPart}"`);
  const response = await fetch(`${MAILPIT_URL}/api/v1/search?query=${query}`);
  return (await response.json()) as MailpitSearch;
};

/**
 * How many emails Mailpit holds for one recipient whose subject contains
 * `subjectPart`. Use this to count: `findEmails` returns one page, and a
 * subject with no run code in it gets one more email with each run.
 */
export const countEmails = async (to: string, subjectPart: string): Promise<number> =>
  (await searchEmails(to, subjectPart)).messages_count;

/** The newest emails in Mailpit for one recipient whose subject contains `subjectPart`: one page of them. */
export const findEmails = async (to: string, subjectPart: string): Promise<Email[]> => {
  const { messages } = await searchEmails(to, subjectPart);

  return await Promise.all(
    messages.map(async (summary) => {
      const detail = (await (await fetch(`${MAILPIT_URL}/api/v1/message/${summary.ID}`)).json()) as {
        Text: string;
      };
      return { to: summary.To[0].Address, subject: summary.Subject, text: detail.Text };
    }),
  );
};

/** Waits until exactly one matching email is in Mailpit and returns it. */
export const expectOneEmail = async (to: string, subjectPart: string): Promise<Email> => {
  await expect
    .poll(async () => (await findEmails(to, subjectPart)).length, {
      message: `one email to ${to} about "${subjectPart}"`,
      timeout: EMAIL_TIMEOUT_MS,
    })
    .toBe(1);
  return (await findEmails(to, subjectPart))[0];
};

/** Waits until Mailpit holds exactly `count` matching emails. */
export const expectEmailCount = async (to: string, subjectPart: string, count: number): Promise<void> => {
  await expect
    .poll(() => countEmails(to, subjectPart), {
      message: `${count} emails to ${to} about "${subjectPart}"`,
      timeout: EMAIL_TIMEOUT_MS,
    })
    .toBe(count);
};

/** Runs the daily reminder workflow now, the same way an operator does. */
export const runOverdueReminders = (): void => {
  execFileSync(
    "docker",
    [
      "compose",
      "exec",
      "-T",
      "-e",
      `N8N_RUNNERS_BROKER_PORT=${CLI_BROKER_PORT}`,
      "n8n",
      "n8n",
      "execute",
      "--id=lendloop-overdue",
    ],
    { stdio: "ignore", timeout: WORKFLOW_TIMEOUT_MS },
  );
};

/** Runs an internal Convex function, as a person with access to the deployment does. */
export const convexRun = (functionName: string, args: Record<string, unknown>): string =>
  execFileSync("npx", ["convex", "run", functionName, JSON.stringify(args)], { encoding: "utf8" }).trim();

const webhookSecret = (): string => {
  const match = /^LENDLOOP_WEBHOOK_SECRET=(.+)$/m.exec(readFileSync(N8N_ENV_FILE, "utf8"));
  if (!match) throw new Error(`LENDLOOP_WEBHOOK_SECRET is not in ${N8N_ENV_FILE}.`);
  return match[1].trim();
};

interface WebhookOptions {
  /** `false` signs with a wrong secret, the way an attacker without the secret must. */
  validSignature: boolean;
}

/** Posts a loan event to the n8n webhook, signed the way Convex signs it. */
export const postLoanEvent = async (
  event: Record<string, unknown>,
  { validSignature }: WebhookOptions,
): Promise<Response> => {
  const rawBody = JSON.stringify(event);
  const timestamp = String(Date.now());
  const secret = validSignature ? webhookSecret() : "an-attacker-does-not-know-the-secret";
  const signature = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");

  return await fetch(`${N8N_URL}${WEBHOOK_PATH}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-lendloop-timestamp": timestamp,
      "x-lendloop-signature": `v1=${signature}`,
    },
    body: rawBody,
  });
};
