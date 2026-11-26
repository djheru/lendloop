import { execFileSync } from "node:child_process";
import { assertCliTarget, targetFromEnv } from "./target";

/**
 * Runs an internal Convex function the way a person with access to the
 * deployment does. Roles and rate limits change only this way: no function
 * that a browser can call changes them. See convex/users.ts.
 *
 * Playwright runs this file in Node.js. Convex does not deploy it.
 */

const convex = (args: string[]): string =>
  execFileSync("npx", ["convex", ...args], { stdio: "pipe", encoding: "utf8" });

const namesDeployment = (value: unknown): value is { url: string } =>
  typeof value === "object" && value !== null && "url" in value && typeof value.url === "string";

/**
 * The deployment that the Convex CLI selects. The CLI decides that from
 * several variables and files, so this code asks the CLI and does not copy
 * its rules. `function-spec` reads and changes nothing.
 */
const selectedDeploymentUrl = (): string => {
  const answer: unknown = JSON.parse(convex(["function-spec"]));
  if (!namesDeployment(answer)) {
    throw new Error("The Convex CLI did not say which deployment it selects. Refusing to write.");
  }
  return answer.url;
};

/** The check passed one time in this process. The environment does not change after that. */
let cliTargetIsSafe = false;

/** Checks where the Convex CLI would write, and only then runs the function. */
export const runInternal = (name: string, args: Record<string, string>): void => {
  if (!cliTargetIsSafe) {
    const { convexUrl, allowRemote } = targetFromEnv(process.env);
    assertCliTarget({ convexUrl, cliUrl: selectedDeploymentUrl(), allowRemote });
    cliTargetIsSafe = true;
  }
  convex(["run", name, JSON.stringify(args)]);
};
