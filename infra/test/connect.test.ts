import { CloudFormationClient, DescribeStacksCommand } from "@aws-sdk/client-cloudformation";
import {
  GetSecretValueCommand,
  PutSecretValueCommand,
  SecretsManagerClient,
} from "@aws-sdk/client-secrets-manager";
import { GetCommandInvocationCommand, SendCommandCommand, SSMClient } from "@aws-sdk/client-ssm";
import { mockClient } from "aws-sdk-client-mock";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { connect, convexEnvInput, generateSecret, parseDeployKey, readStackOutputs } from "../lib/connect";
import type { ConnectDependencies } from "../lib/connect";

const cloudFormation = mockClient(CloudFormationClient);
const secretsManager = mockClient(SecretsManagerClient);
const ssm = mockClient(SSMClient);

const STACK = "LendloopN8n";
const DEPLOY_KEY = "prod:happy-otter-123|not-a-real-token";
const WEBHOOK_SECRET = "a".repeat(64);
const API_SECRET = "b".repeat(64);
const OUTPUTS = {
  InstanceId: "i-0123456789abcdef0",
  WebhookUrl: "https://n8n.example.com/webhook/lendloop/loan-events",
  WebhookSecretArn: "arn:aws:secretsmanager:us-east-1:123456789012:secret:WebhookSecret-AbCdEf",
  ApiSecretArn: "arn:aws:secretsmanager:us-east-1:123456789012:secret:ApiSecret-AbCdEf",
  ConvexDeployment: "happy-otter-123",
};

/**
 * What a mocked client received. The matcher package of the mock library does
 * not load under this Vitest version, so the tests read the calls directly.
 */
const stackNamesAsked = (): unknown[] =>
  cloudFormation.commandCalls(DescribeStacksCommand).map((call) => call.args[0].input.StackName);
const secretsWritten = (): unknown[] =>
  secretsManager.commandCalls(PutSecretValueCommand).map((call) => call.args[0].input);
const secretsRead = (): number => secretsManager.commandCalls(GetSecretValueCommand).length;
const commandsSent = (): unknown[] => ssm.commandCalls(SendCommandCommand).map((call) => call.args[0].input);
const statusChecks = (): number => ssm.commandCalls(GetCommandInvocationCommand).length;

const stackWith = (outputs: Record<string, string>) => ({
  Stacks: [
    {
      StackName: STACK,
      CreationTime: new Date(0),
      StackStatus: "CREATE_COMPLETE" as const,
      Outputs: Object.entries(outputs).map(([OutputKey, OutputValue]) => ({ OutputKey, OutputValue })),
    },
  ],
});

interface Harness {
  dependencies: ConnectDependencies;
  lines: string[];
  setConvexEnv: ReturnType<typeof vi.fn<(input: string) => void>>;
}

const harness = (): Harness => {
  const lines: string[] = [];
  const setConvexEnv = vi.fn<(input: string) => void>();
  const secrets = [WEBHOOK_SECRET, API_SECRET];
  return {
    lines,
    setConvexEnv,
    dependencies: {
      cloudFormation: new CloudFormationClient({ region: "us-east-1" }),
      secretsManager: new SecretsManagerClient({ region: "us-east-1" }),
      ssm: new SSMClient({ region: "us-east-1" }),
      setConvexEnv,
      generateSecret: () => secrets.shift() ?? "",
      sleep: async () => {},
      log: (line) => lines.push(line),
    },
  };
};

const run = (testHarness: Harness, options: { deployKey?: string; confirmed?: boolean } = {}) =>
  connect(testHarness.dependencies, {
    stackName: STACK,
    deployKey: "deployKey" in options ? options.deployKey : DEPLOY_KEY,
    confirmed: options.confirmed ?? true,
  });

beforeEach(() => {
  cloudFormation.reset();
  secretsManager.reset();
  ssm.reset();
  cloudFormation.on(DescribeStacksCommand).resolves(stackWith(OUTPUTS));
  secretsManager.on(PutSecretValueCommand).resolves({});
  ssm.on(SendCommandCommand).resolves({ Command: { CommandId: "command-1" } });
  ssm.on(GetCommandInvocationCommand).resolves({ Status: "Success" });
});

describe("parseDeployKey", () => {
  it("reads the kind and the deployment name, and drops the token", () => {
    const key = parseDeployKey(` ${DEPLOY_KEY} `);
    expect(key).toEqual({ kind: "prod", deployment: "happy-otter-123" });
    expect(JSON.stringify(key)).not.toContain("not-a-real-token");
  });

  it.each([undefined, "", "happy-otter-123", "prod:happy-otter-123", "prod:happy-otter-123|", "prod:|token"])(
    "does not accept %j",
    (value) => {
      expect(parseDeployKey(value)).toBeNull();
    },
  );
});

describe("generateSecret", () => {
  it("makes 64 hexadecimal characters, and a new value each time", () => {
    const [first, second] = [generateSecret(), generateSecret()];
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(second).not.toBe(first);
  });
});

describe("convexEnvInput", () => {
  it("writes one NAME=value line for each variable", () => {
    expect(convexEnvInput({ A: "1", B: "two" })).toBe("A=1\nB=two\n");
  });
});

describe("readStackOutputs", () => {
  it("reads the five outputs that the connect steps need", async () => {
    const outputs = await readStackOutputs(new CloudFormationClient({ region: "us-east-1" }), STACK);
    expect(outputs).toEqual({
      instanceId: OUTPUTS.InstanceId,
      webhookUrl: OUTPUTS.WebhookUrl,
      webhookSecretArn: OUTPUTS.WebhookSecretArn,
      apiSecretArn: OUTPUTS.ApiSecretArn,
      convexDeployment: OUTPUTS.ConvexDeployment,
    });
    expect(stackNamesAsked()).toEqual([STACK]);
  });

  it("names the output that the stack does not have", async () => {
    const { WebhookUrl: _webhookUrl, ...incomplete } = OUTPUTS;
    cloudFormation.on(DescribeStacksCommand).resolves(stackWith(incomplete));
    await expect(readStackOutputs(new CloudFormationClient({ region: "us-east-1" }), STACK)).rejects.toThrow(
      "has no output WebhookUrl",
    );
  });

  it("passes over an output that has no name and no value", async () => {
    const { Stacks } = stackWith(OUTPUTS);
    cloudFormation
      .on(DescribeStacksCommand)
      .resolves({ Stacks: Stacks.map((stack) => ({ ...stack, Outputs: [{}, ...stack.Outputs] })) });
    const outputs = await readStackOutputs(new CloudFormationClient({ region: "us-east-1" }), STACK);
    expect(outputs.instanceId).toBe(OUTPUTS.InstanceId);
  });

  it("fails for a stack with no outputs at all", async () => {
    cloudFormation.on(DescribeStacksCommand).resolves({});
    await expect(readStackOutputs(new CloudFormationClient({ region: "us-east-1" }), STACK)).rejects.toThrow(
      "has no output InstanceId",
    );
  });
});

describe("connect", () => {
  it("writes the same two new secrets to AWS and to Convex, then restarts n8n", async () => {
    const testHarness = harness();

    await expect(run(testHarness)).resolves.toBe("connected");

    expect(secretsWritten()).toEqual([
      { SecretId: OUTPUTS.WebhookSecretArn, SecretString: WEBHOOK_SECRET },
      { SecretId: OUTPUTS.ApiSecretArn, SecretString: API_SECRET },
    ]);
    expect(testHarness.setConvexEnv).toHaveBeenCalledExactlyOnceWith(
      `LENDLOOP_WEBHOOK_SECRET=${WEBHOOK_SECRET}\nLENDLOOP_API_SECRET=${API_SECRET}\nN8N_WEBHOOK_URL=${OUTPUTS.WebhookUrl}\n`,
    );
    expect(commandsSent()).toEqual([
      expect.objectContaining({
        DocumentName: "AWS-RunShellScript",
        InstanceIds: [OUTPUTS.InstanceId],
        Parameters: { commands: ["systemctl restart lendloop-n8n", "systemctl is-active lendloop-n8n"] },
      }),
    ]);
  });

  it("never reads a secret back", async () => {
    await run(harness());
    expect(secretsWritten()).toHaveLength(2);
    expect(secretsRead()).toBe(0);
  });

  it("prints the target, and prints no secret and no part of the deploy key", async () => {
    const testHarness = harness();
    await run(testHarness);
    const output = testHarness.lines.join("\n");

    expect(output).toContain("Convex deployment: happy-otter-123 (prod)");
    expect(output).toContain(`n8n host:          ${OUTPUTS.InstanceId}`);
    expect(output).not.toContain(WEBHOOK_SECRET);
    expect(output).not.toContain(API_SECRET);
    expect(output).not.toContain("not-a-real-token");
  });

  it("changes nothing without the confirmation, and says what it would do", async () => {
    const testHarness = harness();

    await expect(run(testHarness, { confirmed: false })).resolves.toBe("planned");

    expect(testHarness.lines.join("\n")).toContain("Run it again with --yes");
    expect(secretsWritten()).toEqual([]);
    expect(testHarness.setConvexEnv).not.toHaveBeenCalled();
    expect(commandsSent()).toEqual([]);
  });

  it.each([undefined, "", "not a key"])(
    "stops before any AWS call when the deploy key is %j",
    async (deployKey) => {
      await expect(run(harness(), { deployKey })).rejects.toThrow("CONVEX_DEPLOY_KEY is not set");
      expect(stackNamesAsked()).toEqual([]);
    },
  );

  it("stops when the deploy key belongs to another Convex deployment", async () => {
    const testHarness = harness();

    await expect(run(testHarness, { deployKey: "prod:calm-lion-456|not-a-real-token" })).rejects.toThrow(
      "belongs to the Convex deployment calm-lion-456. The stack LendloopN8n calls happy-otter-123. Nothing was changed.",
    );

    expect(secretsWritten()).toEqual([]);
    expect(testHarness.setConvexEnv).not.toHaveBeenCalled();
  });

  it("says that the two sides differ when Convex refuses, and does not restart n8n", async () => {
    const testHarness = harness();
    testHarness.setConvexEnv.mockImplementation((input) => {
      // The real error of a command holds its input. The message must not repeat it.
      throw new Error(`Command failed: ${input}`);
    });

    const failure = await run(testHarness).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toContain("AWS has them and Convex does not");
    expect((failure as Error).message).not.toContain(WEBHOOK_SECRET);
    expect(commandsSent()).toEqual([]);
  });

  it("waits while the restart runs", async () => {
    ssm
      .on(GetCommandInvocationCommand)
      .resolvesOnce({ Status: "Pending" })
      .resolvesOnce({ Status: "InProgress" })
      .resolves({ Status: "Success" });

    await expect(run(harness())).resolves.toBe("connected");
    expect(statusChecks()).toBe(3);
  });

  it("asks again when Systems Manager does not know the command yet", async () => {
    const unknown = Object.assign(new Error("not yet"), { name: "InvocationDoesNotExist" });
    ssm.on(GetCommandInvocationCommand).rejectsOnce(unknown).resolves({ Status: "Success" });

    await expect(run(harness())).resolves.toBe("connected");
    expect(statusChecks()).toBe(2);
  });

  it("reports a failed restart with the end of its error output", async () => {
    ssm.on(GetCommandInvocationCommand).resolves({
      Status: "Failed",
      StandardErrorContent:
        "Job for lendloop-n8n.service failed because the control process exited with error code.\n",
    });

    await expect(run(harness())).rejects.toThrow(
      /status Failed\. Job for lendloop-n8n\.service failed .* journalctl -u lendloop-n8n/,
    );
  });

  it("reports a failed restart that gave no error output", async () => {
    ssm.on(GetCommandInvocationCommand).resolves({ Status: "TimedOut" });
    await expect(run(harness())).rejects.toThrow("ended with the status TimedOut. Read the unit log");
  });

  it("gives up when the restart does not finish in ten minutes", async () => {
    ssm.on(GetCommandInvocationCommand).resolves({});
    await expect(run(harness())).rejects.toThrow("did not finish in time");
  });

  it("stops when Systems Manager does not accept the command", async () => {
    ssm.on(SendCommandCommand).resolves({});
    await expect(run(harness())).rejects.toThrow("did not accept the restart command");
  });

  it("does not hide another error of Systems Manager", async () => {
    ssm.on(GetCommandInvocationCommand).rejects(new Error("AccessDenied"));
    await expect(run(harness())).rejects.toThrow("AccessDenied");
  });

  it("does not hide an error that is not an Error object", async () => {
    ssm.on(GetCommandInvocationCommand).callsFake(() => Promise.reject("a plain text"));
    await expect(run(harness())).rejects.toBe("a plain text");
  });
});
