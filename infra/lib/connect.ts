import { randomBytes } from "node:crypto";
import { DescribeStacksCommand } from "@aws-sdk/client-cloudformation";
import type { CloudFormationClient } from "@aws-sdk/client-cloudformation";
import { PutSecretValueCommand } from "@aws-sdk/client-secrets-manager";
import type { SecretsManagerClient } from "@aws-sdk/client-secrets-manager";
import { GetCommandInvocationCommand, SendCommandCommand } from "@aws-sdk/client-ssm";
import type { SSMClient } from "@aws-sdk/client-ssm";
import { STACK_UNIT } from "./constants";
import { OUTPUTS } from "./n8n-stack";

/**
 * Connects the n8n host to the Convex deployment: both must hold the same two
 * HMAC secrets, and Convex must know the address of the webhook.
 *
 * The secrets are made here and written to both sides. These steps read no
 * secret back, print none, and put none on a command line. The Convex CLI,
 * which sets the variables, first lists the variables that the deployment
 * has, to compare them. It prints no value. To rotate the secrets, run the
 * same steps again.
 */

const SECRET_BYTES = 32;
const SHELL_DOCUMENT = "AWS-RunShellScript";
const POLL_INTERVAL_MS = 5_000;
/** The restart runs the init container and waits for n8n to be healthy. */
const RESTART_TIMEOUT_MS = 10 * 60 * 1000;
const WAITING_STATUSES: readonly string[] = ["Pending", "InProgress", "Delayed"];
const ERROR_TEXT_LIMIT = 500;

/** `prod:happy-otter-123|<token>`. The token part never leaves this function. */
const DEPLOY_KEY_PATTERN = /^([a-z]+):([a-z0-9-]+)\|.+$/;

export interface DeployKey {
  /** `prod`, `dev`, or `preview`. */
  kind: string;
  /** The name of the deployment that the key belongs to. */
  deployment: string;
}

export const parseDeployKey = (value: string | undefined): DeployKey | null => {
  const match = DEPLOY_KEY_PATTERN.exec(value?.trim() ?? "");
  const [, kind, deployment] = match ?? [];
  return kind === undefined || deployment === undefined ? null : { kind, deployment };
};

export interface StackOutputs {
  instanceId: string;
  webhookUrl: string;
  webhookSecretArn: string;
  apiSecretArn: string;
  convexDeployment: string;
}

export const readStackOutputs = async (
  cloudFormation: CloudFormationClient,
  stackName: string,
): Promise<StackOutputs> => {
  const { Stacks } = await cloudFormation.send(new DescribeStacksCommand({ StackName: stackName }));
  const values = new Map(
    (Stacks?.[0]?.Outputs ?? []).map(({ OutputKey, OutputValue }) => [OutputKey ?? "", OutputValue ?? ""]),
  );
  const required = (name: string): string => {
    const value = values.get(name) ?? "";
    if (value === "")
      throw new Error(`The stack ${stackName} has no output ${name}. Deploy the stack first.`);
    return value;
  };
  return {
    instanceId: required(OUTPUTS.instanceId),
    webhookUrl: required(OUTPUTS.webhookUrl),
    webhookSecretArn: required(OUTPUTS.webhookSecretArn),
    apiSecretArn: required(OUTPUTS.apiSecretArn),
    convexDeployment: required(OUTPUTS.convexDeployment),
  };
};

/** 64 hexadecimal characters, the form that the n8n init script accepts. */
export const generateSecret = (): string => randomBytes(SECRET_BYTES).toString("hex");

/** The lines that `npx convex env set` reads from standard input. */
export const convexEnvInput = (variables: Readonly<Record<string, string>>): string =>
  Object.entries(variables)
    .map(([name, value]) => `${name}=${value}\n`)
    .join("");

export interface ConnectDependencies {
  cloudFormation: CloudFormationClient;
  secretsManager: SecretsManagerClient;
  ssm: SSMClient;
  /** Gives the lines to the Convex CLI on standard input. The CLI acts on the deployment of the deploy key. */
  setConvexEnv: (input: string) => void;
  generateSecret: () => string;
  sleep: (milliseconds: number) => Promise<void>;
  log: (line: string) => void;
}

export interface ConnectOptions {
  stackName: string;
  /** The value of `CONVEX_DEPLOY_KEY`. */
  deployKey: string | undefined;
  /** Without it, the function says what it would do and changes nothing. */
  confirmed: boolean;
}

export type ConnectResult = "connected" | "planned";

const restartStack = async ({ ssm, sleep }: ConnectDependencies, instanceId: string): Promise<void> => {
  const { Command } = await ssm.send(
    new SendCommandCommand({
      DocumentName: SHELL_DOCUMENT,
      InstanceIds: [instanceId],
      Comment: "LendLoop: restart n8n with the new shared secrets",
      Parameters: { commands: [`systemctl restart ${STACK_UNIT}`, `systemctl is-active ${STACK_UNIT}`] },
    }),
  );
  const commandId = Command?.CommandId;
  if (commandId === undefined) throw new Error("Systems Manager did not accept the restart command.");

  for (let waited = 0; waited < RESTART_TIMEOUT_MS; waited += POLL_INTERVAL_MS) {
    await sleep(POLL_INTERVAL_MS);
    const invocation = await ssm
      .send(new GetCommandInvocationCommand({ CommandId: commandId, InstanceId: instanceId }))
      .catch((error: unknown) => {
        // Systems Manager knows the command a moment after it accepted it.
        if (error instanceof Error && error.name === "InvocationDoesNotExist") return null;
        throw error;
      });
    const status = invocation?.Status ?? "Pending";
    if (WAITING_STATUSES.includes(status)) continue;
    if (status === "Success") return;
    // The output of systemctl names the unit and its state. It holds no secret.
    const detail = (invocation?.StandardErrorContent ?? "").trim().slice(-ERROR_TEXT_LIMIT);
    throw new Error(
      `The restart of n8n ended with the status ${status}.${detail === "" ? "" : ` ${detail}`} ` +
        "Read the unit log on the host: journalctl -u lendloop-n8n",
    );
  }
  throw new Error("The restart of n8n did not finish in time. Read the unit log on the host.");
};

export const connect = async (
  dependencies: ConnectDependencies,
  { stackName, deployKey, confirmed }: ConnectOptions,
): Promise<ConnectResult> => {
  const { cloudFormation, secretsManager, setConvexEnv, log } = dependencies;

  const key = parseDeployKey(deployKey);
  if (key === null) {
    throw new Error(
      "CONVEX_DEPLOY_KEY is not set, or it is not a Convex deploy key. " +
        "Export the deploy key of the production deployment in this terminal, and only in this terminal.",
    );
  }

  const outputs = await readStackOutputs(cloudFormation, stackName);
  if (key.deployment !== outputs.convexDeployment) {
    throw new Error(
      `CONVEX_DEPLOY_KEY belongs to the Convex deployment ${key.deployment}. ` +
        `The stack ${stackName} calls ${outputs.convexDeployment}. Nothing was changed.`,
    );
  }

  log(`Stack:             ${stackName}`);
  log(`n8n host:          ${outputs.instanceId}`);
  log(`Convex deployment: ${key.deployment} (${key.kind})`);
  log(`Webhook address:   ${outputs.webhookUrl}`);
  if (!confirmed) {
    log("");
    log("This command makes two new shared secrets, writes them to AWS Secrets Manager and to Convex,");
    log("sets N8N_WEBHOOK_URL in Convex, and restarts n8n. Run it again with --yes to do that.");
    return "planned";
  }

  const webhookSecret = dependencies.generateSecret();
  const apiSecret = dependencies.generateSecret();

  await Promise.all([
    secretsManager.send(
      new PutSecretValueCommand({ SecretId: outputs.webhookSecretArn, SecretString: webhookSecret }),
    ),
    secretsManager.send(
      new PutSecretValueCommand({ SecretId: outputs.apiSecretArn, SecretString: apiSecret }),
    ),
  ]);
  log("AWS Secrets Manager has the two new secrets.");

  try {
    setConvexEnv(
      convexEnvInput({
        LENDLOOP_WEBHOOK_SECRET: webhookSecret,
        LENDLOOP_API_SECRET: apiSecret,
        N8N_WEBHOOK_URL: outputs.webhookUrl,
      }),
    );
  } catch {
    // The error of the Convex CLI is not shown: it can repeat its input.
    throw new Error(
      "Convex did not take the new values. AWS has them and Convex does not, so the two sides differ. " +
        "Check CONVEX_DEPLOY_KEY and run the command again: it writes new values to both sides.",
    );
  }
  log("Convex has LENDLOOP_WEBHOOK_SECRET, LENDLOOP_API_SECRET, and N8N_WEBHOOK_URL.");

  log("Restarting n8n on the host. This takes about one minute.");
  await restartStack(dependencies, outputs.instanceId);
  log("n8n runs with the new secrets. Convex and n8n are connected.");
  return "connected";
};
