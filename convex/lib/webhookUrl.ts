/**
 * Rules for the address that Convex sends loan events to (`N8N_WEBHOOK_URL`).
 *
 * A loan event holds the email address of a recipient, and its signature
 * lets the receiver act on it. Over plain HTTP, any machine on the path can
 * read both. So plain HTTP is for a machine-local address only, which is how
 * n8n runs in local development.
 */

/** n8n on the developer's own machine. A name without a dot is a container name. */
const LOCAL_HOSTS: readonly string[] = ["localhost", "127.0.0.1", "[::1]", "host.docker.internal"];

const isLocalHost = (hostname: string): boolean => LOCAL_HOSTS.includes(hostname) || !hostname.includes(".");

/** The reason why Convex must not send to this address, or `null` if it can. */
export const webhookUrlProblem = (value: string): string | null => {
  if (!URL.canParse(value)) return "N8N_WEBHOOK_URL is not a URL.";

  const url = new URL(value);
  if (url.protocol === "https:") return null;
  if (url.protocol !== "http:") return "N8N_WEBHOOK_URL must start with https://.";
  return isLocalHost(url.hostname) ? null : "N8N_WEBHOOK_URL must use https:// for a host that is not local.";
};

const FIRST_REDIRECT_STATUS = 300;
const FIRST_CLIENT_ERROR_STATUS = 400;

/**
 * True for an answer that points at another address. Convex sends the webhook
 * with `redirect: "manual"`, so the signed body never goes to an address that
 * is not the one in `N8N_WEBHOOK_URL`.
 */
export const isRedirect = (response: Pick<Response, "status" | "type">): boolean =>
  response.type === "opaqueredirect" ||
  (response.status >= FIRST_REDIRECT_STATUS && response.status < FIRST_CLIENT_ERROR_STATUS);
