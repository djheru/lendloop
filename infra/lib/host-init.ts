import { readdirSync } from "node:fs";
import path from "node:path";
import * as ec2 from "aws-cdk-lib/aws-ec2";
import {
  COMPOSE_SHA256,
  COMPOSE_VERSION,
  HOST_DIRECTORY,
  HOST_SETTINGS_FILE,
  METRIC_NAMESPACE,
  STACK_UNIT,
  hostFile,
  repositoryDirectory,
} from "./constants";

/**
 * The cfn-init configuration of the n8n host: everything that turns a new
 * Amazon Linux instance into the n8n server.
 *
 * - On the first start, the user data runs `cfn-init` and then `cfn-signal`.
 *   CloudFormation waits for that signal, so a host that cannot start n8n
 *   fails the deployment.
 * - After that, `cfn-hup` watches the metadata of the instance. A deployment
 *   that changes a file here reaches the running host in about a minute, and
 *   cfn-init restarts the services that use the file.
 */

/** The settings that the host scripts and Docker Compose read. No secret is in here. */
export interface HostSettings {
  AWS_REGION: string;
  N8N_HOSTNAME: string;
  LOG_GROUP: string;
  GENERIC_TIMEZONE: string;
  LENDLOOP_API_BASE_URL: string;
  LENDLOOP_APP_URL: string;
  LENDLOOP_EMAIL_FROM: string;
  LENDLOOP_SMTP_HOST: string;
  LENDLOOP_SMTP_PORT: string;
  LENDLOOP_SMTP_SECURE: "true" | "false";
  /** The secrets are named, not held. `render-env.py` reads the values on the host. */
  SECRET_ID_ENCRYPTION_KEY: string;
  SECRET_ID_WEBHOOK: string;
  SECRET_ID_API: string;
  SECRET_ID_SMTP: string;
}

export type HostArchitecture = keyof typeof COMPOSE_SHA256;

export interface HostInitProps {
  stackName: string;
  stackId: string;
  region: string;
  /** The logical ID of the instance in the template. cfn-hup watches the metadata of that resource. */
  instanceLogicalId: string;
  architecture: HostArchitecture;
  /** The Elastic IP address that the instance takes when it starts. */
  addressAllocationId: string;
  address: string;
  settings: HostSettings;
}

export const CONFIG_SET = "default";

const HOST_BIN = `${HOST_DIRECTORY}/bin`;
const AGENT_CONFIG_FILE = `${HOST_DIRECTORY}/cloudwatch-agent.json`;
const AGENT_CONTROL = "/opt/aws/amazon-cloudwatch-agent/bin/amazon-cloudwatch-agent-ctl";
const CFN_INIT = "/opt/aws/bin/cfn-init";
const EXECUTABLE = "000755";
const ROOT_ONLY = "000400";
/**
 * How often cfn-hup asks CloudFormation for the configuration. Its first
 * answer after the setup is its starting point, so a change that is deployed
 * before that first check waits for the next change. One minute keeps that
 * window short.
 */
const CFN_HUP_INTERVAL_MINUTES = 1;
const AGENT_INTERVAL_SECONDS = 60;
const SYSTEMD = { serviceManager: ec2.ServiceManager.SYSTEMD } as const;
const INIT_SCRIPT_PATTERN = /^[\w-]+\.(sh|mjs)$/;
const WORKFLOW_PATTERN = /^[\w-]+\.json$/;

/**
 * The files of one repository folder, as cfn-init files. They are small, so
 * they are part of the template. The other way is an S3 asset, and then the
 * instance role could read every asset of every CDK app in the account.
 *
 * Only names that match the pattern go to the host. A file such as `.env`
 * cannot match.
 */
const repositoryFiles = (
  directory: Parameters<typeof repositoryDirectory>[0],
  pattern: RegExp,
  options: ec2.InitFileOptions,
): ec2.InitElement[] =>
  readdirSync(repositoryDirectory(directory))
    .filter((name) => pattern.test(name))
    .sort()
    .map((name) =>
      ec2.InitFile.fromFileInline(
        `${HOST_DIRECTORY}/${directory}/${name}`,
        path.join(repositoryDirectory(directory), name),
        // Byte for byte: the init script makes a checksum of these files.
        { ...options, base64Encoded: true },
      ),
    );

/** `NAME=value` lines. systemd, Docker Compose, and `render-env.py` read this form. */
export const renderSettings = (settings: HostSettings): string =>
  `${Object.entries(settings)
    .map(([name, value]) => `${name}=${value}`)
    .join("\n")}\n`;

const cfnHupConfig = ({ stackId, region }: HostInitProps): string =>
  [
    "[main]",
    `stack=${stackId}`,
    `region=${region}`,
    `interval=${CFN_HUP_INTERVAL_MINUTES}`,
    "verbose=false",
    "",
  ].join("\n");

const cfnHupHook = ({ stackName, region, instanceLogicalId }: HostInitProps): string =>
  [
    "[cfn-auto-reloader-hook]",
    "triggers=post.update",
    `path=Resources.${instanceLogicalId}.Metadata.AWS::CloudFormation::Init`,
    `action=${CFN_INIT} --verbose --stack ${stackName} --resource ${instanceLogicalId} --region ${region} --configsets ${CONFIG_SET}`,
    "runas=root",
    "",
  ].join("\n");

/** Memory and disk are not EC2 metrics: the agent on the host measures them. It also sends the setup logs. */
const agentConfig = (logGroupName: string): string => {
  const logFile = (filePath: string, stream: string) => ({
    file_path: filePath,
    log_group_name: logGroupName,
    log_stream_name: `host/${stream}`,
  });
  return `${JSON.stringify(
    {
      agent: { metrics_collection_interval: AGENT_INTERVAL_SECONDS },
      metrics: {
        namespace: METRIC_NAMESPACE,
        append_dimensions: { InstanceId: "${aws:InstanceId}" },
        // One series for each metric, with the instance as its only dimension. The alarms read these.
        aggregation_dimensions: [["InstanceId"]],
        metrics_collected: {
          mem: { measurement: ["mem_used_percent"] },
          disk: { measurement: ["used_percent"], resources: ["/"], drop_device: true },
        },
      },
      logs: {
        logs_collected: {
          files: {
            collect_list: [
              logFile("/var/log/cloud-init-output.log", "cloud-init-output"),
              logFile("/var/log/cfn-init.log", "cfn-init"),
              logFile("/var/log/cfn-init-cmd.log", "cfn-init-cmd"),
              logFile("/var/log/cfn-hup.log", "cfn-hup"),
            ],
          },
        },
      },
    },
    null,
    2,
  )}\n`;
};

export const createHostInit = (props: HostInitProps): ec2.CloudFormationInit => {
  // A change to a file with this handle makes cfn-init restart the service that holds the handle.
  const reloaderChanged = new ec2.InitServiceRestartHandle();
  const stackChanged = new ec2.InitServiceRestartHandle();
  const stackFile = { serviceRestartHandles: [stackChanged] };

  return ec2.CloudFormationInit.fromConfigSets({
    // In this order. cfn-init stops at the first step that fails.
    configSets: { [CONFIG_SET]: ["address", "reloader", "install", "agent", "stack"] },
    configs: {
      // First of all: the address that the DNS record points at.
      address: new ec2.InitConfig([
        ec2.InitFile.fromFileInline(`${HOST_BIN}/associate-address.sh`, hostFile("associate-address.sh"), {
          mode: EXECUTABLE,
        }),
        ec2.InitCommand.argvCommand(
          [`${HOST_BIN}/associate-address.sh`, props.addressAllocationId, props.address, props.region],
          { key: "01-associate-address" },
        ),
      ]),

      // cfn-hup: applies later changes of this configuration to the running host.
      reloader: new ec2.InitConfig([
        ec2.InitFile.fromString("/etc/cfn/cfn-hup.conf", cfnHupConfig(props), {
          mode: ROOT_ONLY,
          serviceRestartHandles: [reloaderChanged],
        }),
        ec2.InitFile.fromString("/etc/cfn/hooks.d/cfn-auto-reloader.conf", cfnHupHook(props), {
          mode: ROOT_ONLY,
          serviceRestartHandles: [reloaderChanged],
        }),
        ec2.InitService.enable("cfn-hup", { ...SYSTEMD, serviceRestartHandle: reloaderChanged }),
      ]),

      install: new ec2.InitConfig([
        ec2.InitPackage.yum("docker"),
        ec2.InitPackage.yum("amazon-cloudwatch-agent"),
        ec2.InitFile.fromFileInline(`${HOST_BIN}/install-compose.sh`, hostFile("install-compose.sh"), {
          mode: EXECUTABLE,
        }),
        ec2.InitCommand.argvCommand(
          [`${HOST_BIN}/install-compose.sh`, COMPOSE_VERSION, COMPOSE_SHA256[props.architecture]],
          { key: "01-install-compose" },
        ),
        // Amazon Linux starts an SSH server. Nobody can reach it and no key
        // exists, and a person uses Session Manager. So it does not run.
        ec2.InitCommand.shellCommand("systemctl disable --now sshd", { key: "02-stop-ssh-server" }),
        ec2.InitService.enable("docker", SYSTEMD),
      ]),

      // Before the n8n stack. If n8n cannot start, the reason is in CloudWatch
      // Logs, also after CloudFormation has removed the instance.
      agent: new ec2.InitConfig([
        ec2.InitFile.fromString(AGENT_CONFIG_FILE, agentConfig(props.settings.LOG_GROUP)),
        ec2.InitCommand.argvCommand(
          [AGENT_CONTROL, "-a", "fetch-config", "-m", "ec2", "-s", "-c", `file:${AGENT_CONFIG_FILE}`],
          { key: "01-start-agent" },
        ),
      ]),

      stack: new ec2.InitConfig([
        // The same scripts and workflows as in local development, from the repository.
        ...repositoryFiles("n8n/init", INIT_SCRIPT_PATTERN, stackFile),
        ...repositoryFiles("n8n/workflows", WORKFLOW_PATTERN, stackFile),
        ec2.InitFile.fromFileInline(
          `${HOST_DIRECTORY}/docker-compose.yml`,
          hostFile("docker-compose.yml"),
          stackFile,
        ),
        ec2.InitFile.fromFileInline(`${HOST_DIRECTORY}/Caddyfile`, hostFile("Caddyfile"), stackFile),
        ec2.InitFile.fromFileInline(`${HOST_BIN}/render-env.py`, hostFile("render-env.py"), {
          mode: EXECUTABLE,
          ...stackFile,
        }),
        ec2.InitFile.fromString(HOST_SETTINGS_FILE, renderSettings(props.settings), stackFile),
        ec2.InitFile.fromFileInline(
          `/etc/systemd/system/${STACK_UNIT}.service`,
          hostFile(`${STACK_UNIT}.service`),
          stackFile,
        ),
        ec2.InitCommand.shellCommand("systemctl daemon-reload", { key: "01-daemon-reload" }),
        // The start waits until n8n is healthy. A failed start fails cfn-init.
        ec2.InitService.enable(STACK_UNIT, { ...SYSTEMD, serviceRestartHandle: stackChanged }),
      ]),
    },
  });
};
