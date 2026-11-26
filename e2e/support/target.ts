/**
 * Decides if the end-to-end tests can run against a target.
 *
 * The setup creates accounts with `+clerk_test` addresses and makes one of
 * them an admin. A Clerk development instance lets anyone sign in to such an
 * address with a fixed code. That is fine on a developer's machine and a
 * backdoor on a deployment that holds real data.
 *
 * The app address alone does not answer the question: an app on `localhost`
 * can use a Convex deployment in the cloud. So there are two checks.
 *
 * 1. `assertSafeTarget` reads the environment. `playwright.config.ts` runs it
 *    before anything starts: no server, no setup, and no teardown.
 * 2. `assertCliTarget` compares the deployment that the Convex CLI selects
 *    with the one that the app uses. `support/operator.ts` runs it before the
 *    first write. The CLI reads variables and files that the first check does
 *    not model, so the second check asks the CLI.
 */
export interface TestTarget {
  /** The app under test. */
  appUrl: string;
  /** The Convex deployment that the app reads and writes. */
  convexUrl: string;
  /** The names of the variables that are set and that send the Convex CLI to another deployment. */
  cliOverrides: string[];
  clerkSecretKey: string | undefined;
  /** `E2E_ALLOW_REMOTE=true`: the person who runs the tests accepts a remote target. */
  allowRemote: boolean;
}

export type Environment = Readonly<Record<string, string | undefined>>;

export const DEFAULT_APP_URL = "http://localhost:3000";
export const DEFAULT_CONVEX_URL = "http://127.0.0.1:3210";

/** With one of these set, `npx convex run` ignores `CONVEX_DEPLOYMENT` in `.env.local`. */
const CLI_OVERRIDE_VARIABLES = [
  "CONVEX_DEPLOY_KEY",
  "CONVEX_DEPLOYMENT_TOKEN",
  "CONVEX_SELF_HOSTED_URL",
  "CONVEX_SELF_HOSTED_ADMIN_KEY",
] as const;

const LOCAL_HOSTNAMES = ["localhost", "127.0.0.1", "[::1]"];
const CLERK_DEVELOPMENT_KEY_PREFIX = "sk_test_";
const OVERRIDE_HINT = "Set E2E_ALLOW_REMOTE=true only for a deployment that holds no real data.";

export const targetFromEnv = (env: Environment): TestTarget => ({
  appUrl: env.E2E_APP_URL ?? DEFAULT_APP_URL,
  convexUrl: env.NEXT_PUBLIC_CONVEX_URL ?? DEFAULT_CONVEX_URL,
  cliOverrides: CLI_OVERRIDE_VARIABLES.filter((name) => Boolean(env[name])),
  clerkSecretKey: env.CLERK_SECRET_KEY,
  allowRemote: env.E2E_ALLOW_REMOTE === "true",
});

const hostnameOf = (url: string): string => (URL.canParse(url) ? new URL(url).hostname : url);

const isLocal = (url: string): boolean => LOCAL_HOSTNAMES.includes(hostnameOf(url));

const sameOrigin = (first: string, second: string): boolean =>
  URL.canParse(first) && URL.canParse(second) && new URL(first).origin === new URL(second).origin;

/** The parts of the target that are not on this machine, in words for an error message. */
export const remotePartsOf = (target: TestTarget): string[] => [
  ...(isLocal(target.appUrl) ? [] : [`the app at ${hostnameOf(target.appUrl)}`]),
  ...(isLocal(target.convexUrl) ? [] : [`the Convex deployment at ${hostnameOf(target.convexUrl)}`]),
  // The name of the variable, never its value: three of the four hold a key.
  ...target.cliOverrides.map((name) => `the Convex deployment of ${name}`),
];

/** The first check. Throws if the tests must not start. */
export const assertSafeTarget = (target: TestTarget): void => {
  if (!target.clerkSecretKey) {
    throw new Error("CLERK_SECRET_KEY is not set. The end-to-end tests read it from .env.local.");
  }
  // No override for this one. The test sign-in works only on a development
  // instance, and a production instance holds real members.
  if (!target.clerkSecretKey.startsWith(CLERK_DEVELOPMENT_KEY_PREFIX)) {
    throw new Error(
      "The end-to-end tests create test accounts in Clerk. Refusing to run, because CLERK_SECRET_KEY " +
        `is not the key of a Clerk development instance (${CLERK_DEVELOPMENT_KEY_PREFIX}...).`,
    );
  }

  const remoteParts = remotePartsOf(target);
  if (remoteParts.length > 0 && !target.allowRemote) {
    throw new Error(
      `The end-to-end tests create an admin test account. Refusing to run against ${remoteParts.join(" and ")}. ` +
        OVERRIDE_HINT,
    );
  }
};

export interface CliTarget {
  /** The Convex deployment that the app under test uses. */
  convexUrl: string;
  /** The Convex deployment that the Convex CLI selects, as the CLI reports it. */
  cliUrl: string;
  allowRemote: boolean;
}

/**
 * The second check. Throws unless a write through the Convex CLI lands on the
 * deployment that the tests are about: both on this machine, or the same
 * remote deployment with the override.
 */
export const assertCliTarget = ({ convexUrl, cliUrl, allowRemote }: CliTarget): void => {
  if (isLocal(convexUrl) && isLocal(cliUrl)) return;

  if (!sameOrigin(convexUrl, cliUrl)) {
    throw new Error(
      `Refusing to change a role or a rate limit. The Convex CLI selects the deployment at ${hostnameOf(cliUrl)}, ` +
        `and the app under test uses the one at ${hostnameOf(convexUrl)}. Both must be the same deployment.`,
    );
  }
  if (!allowRemote) {
    throw new Error(
      `Refusing to change a role or a rate limit on the Convex deployment at ${hostnameOf(cliUrl)}. ${OVERRIDE_HINT}`,
    );
  }
};
