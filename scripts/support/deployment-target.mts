/**
 * Keeps the two setup scripts on a development deployment.
 *
 * `npm run setup:clerk` and `npm run setup:automation` write to the Convex
 * deployment that the Convex CLI selects, and the CLI selects it from the
 * environment. A production deploy key in the shell would send every write
 * to production, with no word about it. So each script asks this module
 * first, and stops if anything points at production.
 *
 * Production has its own paths: `infra/` connects n8n to Convex, and
 * docs/production.md describes the Clerk setup.
 */

export type Environment = Readonly<Record<string, string | undefined>>;

/** With one of these set, the Convex CLI ignores `CONVEX_DEPLOYMENT` in `.env.local`. */
const CONVEX_OVERRIDES = [
  "CONVEX_DEPLOY_KEY",
  "CONVEX_DEPLOYMENT_TOKEN",
  "CONVEX_SELF_HOSTED_URL",
  "CONVEX_SELF_HOSTED_ADMIN_KEY",
] as const;

const PRODUCTION_DEPLOYMENT_PREFIX = "prod:";
const CLERK_PRODUCTION_KEY_PREFIX = "sk_live_";

/** The reasons why the target is not a development setup. No reason holds a value of a secret. */
export const productionSignals = (env: Environment): string[] => {
  const signals: string[] = CONVEX_OVERRIDES.filter((name) => Boolean(env[name])).map(
    (name) => `${name} is set, and the Convex CLI then acts on the deployment of that variable`,
  );
  if ((env.CONVEX_DEPLOYMENT ?? "").startsWith(PRODUCTION_DEPLOYMENT_PREFIX)) {
    signals.push("CONVEX_DEPLOYMENT names a production deployment");
  }
  if ((env.CLERK_SECRET_KEY ?? "").startsWith(CLERK_PRODUCTION_KEY_PREFIX)) {
    signals.push("CLERK_SECRET_KEY is the key of a Clerk production instance");
  }
  return signals;
};

/** One line that names the deployment a script is about to change. The name is not a secret. */
export const describeTarget = (env: Environment): string =>
  `Convex deployment: ${env.CONVEX_DEPLOYMENT ?? "not set. Run `npx convex dev` first."}`;

/** The message of a script that stops, or `null` if the target is a development setup. */
export const refusal = (env: Environment): string | null => {
  const signals = productionSignals(env);
  if (signals.length === 0) return null;
  return [
    "This script is for a development setup, and this is not one:",
    ...signals.map((signal) => `  - ${signal}`),
    "Nothing was changed. For production, see docs/n8n-on-aws.md and docs/production.md.",
  ].join("\n");
};
