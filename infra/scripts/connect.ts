/**
 * Connects the deployed n8n host to the Convex production deployment.
 *
 *   export CONVEX_DEPLOY_KEY='prod:...'    # in this terminal only
 *   npm run connect                        # says what it would do
 *   npm run connect -- --yes               # does it
 *
 * The AWS credentials come from the profile of the terminal (AWS_PROFILE).
 * The steps are in lib/connect.ts. This file gives them the real clients.
 */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { CloudFormationClient } from "@aws-sdk/client-cloudformation";
import { SecretsManagerClient } from "@aws-sdk/client-secrets-manager";
import { SSMClient } from "@aws-sdk/client-ssm";
import { loadDeploymentConfig } from "../lib/config";
import { connect, generateSecret } from "../lib/connect";
import { STACK_NAME } from "../lib/constants";

const INFRA_DIRECTORY = path.resolve(__dirname, "..");
const REPOSITORY_DIRECTORY = path.resolve(INFRA_DIRECTORY, "..");
const CONFIRM_FLAG = "--yes";

/**
 * The Convex CLI is a dependency of the app, in the repository root. It reads
 * `NAME=value` lines from standard input, so no value is on a command line.
 * With CONVEX_DEPLOY_KEY in the environment, it acts on the deployment of the key.
 *
 * With several lines, the CLI first lists the variables of the deployment and
 * then changes them. So the key must be able to view and to change environment
 * variables: `deployment:env:view` and `deployment:env:write` in the Convex
 * dashboard. This command does nothing else in Convex.
 */
const setConvexEnv = (input: string): void => {
  execFileSync("npx", ["convex", "env", "set", "--force"], {
    cwd: REPOSITORY_DIRECTORY,
    input,
    stdio: ["pipe", "ignore", "ignore"],
  });
};

const main = async (): Promise<void> => {
  const { region } = loadDeploymentConfig(path.join(INFRA_DIRECTORY, "deployment.json"));
  const result = await connect(
    {
      cloudFormation: new CloudFormationClient({ region }),
      secretsManager: new SecretsManagerClient({ region }),
      ssm: new SSMClient({ region }),
      setConvexEnv,
      generateSecret,
      sleep: async (milliseconds) => {
        await sleep(milliseconds);
      },
      log: (line) => {
        console.info(line);
      },
    },
    {
      stackName: STACK_NAME,
      deployKey: process.env.CONVEX_DEPLOY_KEY,
      confirmed: process.argv.includes(CONFIRM_FLAG),
    },
  );
  if (result === "planned") process.exitCode = 1;
};

main().catch((error: unknown) => {
  console.error(`connect: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
