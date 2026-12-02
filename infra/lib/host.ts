import { Duration, Stack } from "aws-cdk-lib";
import * as ec2 from "aws-cdk-lib/aws-ec2";
import * as iam from "aws-cdk-lib/aws-iam";
import type * as logs from "aws-cdk-lib/aws-logs";
import type { Construct } from "constructs";
import { emailFromAddress, n8nHostName } from "./config";
import type { DeploymentConfig } from "./config";
import { METRIC_NAMESPACE, SMTPS_PORT } from "./constants";
import { CONFIG_SET, createHostInit } from "./host-init";
import type { HostArchitecture } from "./host-init";
import type { AutomationSecrets } from "./secrets";

export interface Host {
  instance: ec2.Instance;
  role: iam.Role;
  /** The Elastic IP address. The DNS record points at it. */
  address: ec2.CfnEIP;
}

export interface HostProps {
  config: DeploymentConfig;
  vpc: ec2.IVpc;
  securityGroup: ec2.ISecurityGroup;
  secrets: AutomationSecrets;
  logGroup: logs.ILogGroup;
  smtpHost: string;
}

/**
 * The name of the instance in the CloudFormation template. The cfn-hup hook
 * on the host names this resource, and the hook is part of the resource, so
 * the name is fixed here and not generated.
 */
const HOST_LOGICAL_ID = "N8nHost";
const ROOT_DEVICE = "/dev/xvda";
const ROOT_VOLUME_GIB = 20;
/** The first start installs packages and pulls two images. */
const SETUP_TIMEOUT = Duration.minutes(20);
/**
 * With one hop, an answer of the instance metadata service does not reach a
 * container. So a process in the n8n container cannot get the credentials of
 * the instance role, which can read the secrets.
 */
const METADATA_HOP_LIMIT = 1;

const architectureOf = (instanceType: ec2.InstanceType): HostArchitecture =>
  instanceType.architecture === ec2.InstanceArchitecture.ARM_64 ? "aarch64" : "x86_64";

const machineImageFor = (config: DeploymentConfig, architecture: HostArchitecture): ec2.IMachineImage =>
  config.amiId === undefined
    ? ec2.MachineImage.latestAmazonLinux2023({
        cpuType: architecture === "aarch64" ? ec2.AmazonLinuxCpuType.ARM_64 : ec2.AmazonLinuxCpuType.X86_64,
      })
    : ec2.MachineImage.genericLinux({ [config.region]: config.amiId });

const createRole = (scope: Construct, { secrets, logGroup }: HostProps, address: ec2.CfnEIP): iam.Role => {
  const stack = Stack.of(scope);
  const role = new iam.Role(scope, "HostRole", {
    assumedBy: new iam.ServicePrincipal("ec2.amazonaws.com"),
    description: "LendLoop n8n host: Session Manager, its own secrets, its own logs and metrics",
    // Session Manager, Run Command, and Patch Manager. No SSH key exists.
    managedPolicies: [iam.ManagedPolicy.fromAwsManagedPolicyName("AmazonSSMManagedInstanceCore")],
  });

  for (const secret of secrets.all) secret.grantRead(role);

  // Docker and the CloudWatch agent write the logs. The agent sends two metrics.
  logGroup.grantWrite(role);
  role.addToPolicy(
    new iam.PolicyStatement({ actions: ["logs:DescribeLogStreams"], resources: [logGroup.logGroupArn] }),
  );
  role.addToPolicy(
    new iam.PolicyStatement({
      actions: ["cloudwatch:PutMetricData"],
      // This action has no resource. The condition holds it to one namespace.
      resources: ["*"],
      conditions: { StringEquals: { "cloudwatch:namespace": METRIC_NAMESPACE } },
    }),
  );

  // The instance takes its own Elastic IP address. See host/associate-address.sh.
  role.addToPolicy(
    new iam.PolicyStatement({
      actions: ["ec2:AssociateAddress"],
      resources: [
        stack.formatArn({ service: "ec2", resource: "elastic-ip", resourceName: address.attrAllocationId }),
        stack.formatArn({ service: "ec2", resource: "instance", resourceName: "*" }),
        stack.formatArn({ service: "ec2", resource: "network-interface", resourceName: "*" }),
      ],
    }),
  );

  return role;
};

export const createHost = (scope: Construct, props: HostProps): Host => {
  const { config, vpc, securityGroup, secrets, logGroup, smtpHost } = props;
  const stack = Stack.of(scope);

  const address = new ec2.CfnEIP(scope, "HostAddress", {
    domain: "vpc",
    tags: [{ key: "Name", value: "lendloop-n8n" }],
  });
  const role = createRole(scope, props, address);

  const instanceType = new ec2.InstanceType(config.instanceType);
  const architecture = architectureOf(instanceType);

  const init = createHostInit({
    stackName: stack.stackName,
    stackId: stack.stackId,
    region: config.region,
    instanceLogicalId: HOST_LOGICAL_ID,
    architecture,
    addressAllocationId: address.attrAllocationId,
    address: address.attrPublicIp,
    settings: {
      AWS_REGION: config.region,
      N8N_HOSTNAME: n8nHostName(config),
      LOG_GROUP: logGroup.logGroupName,
      GENERIC_TIMEZONE: config.timezone,
      LENDLOOP_API_BASE_URL: new URL(config.convexSiteUrl).origin,
      LENDLOOP_APP_URL: new URL(config.appUrl).origin,
      LENDLOOP_EMAIL_FROM: `${config.emailFromName} <${emailFromAddress(config)}>`,
      LENDLOOP_SMTP_HOST: smtpHost,
      LENDLOOP_SMTP_PORT: String(SMTPS_PORT),
      LENDLOOP_SMTP_SECURE: "true",
      SECRET_ID_ENCRYPTION_KEY: secrets.encryptionKey.secretArn,
      SECRET_ID_WEBHOOK: secrets.webhookSecret.secretArn,
      SECRET_ID_API: secrets.apiSecret.secretArn,
      SECRET_ID_SMTP: secrets.smtpCredentials.secretArn,
    },
  });

  const instance = new ec2.Instance(scope, "Host", {
    instanceName: "lendloop-n8n",
    vpc,
    vpcSubnets: { subnetType: ec2.SubnetType.PUBLIC },
    securityGroup,
    role,
    instanceType,
    machineImage: machineImageFor(config, architecture),
    // An address for the first minute, until the instance takes its Elastic IP address.
    associatePublicIpAddress: true,
    blockDevices: [
      {
        deviceName: ROOT_DEVICE,
        volume: ec2.BlockDeviceVolume.ebs(ROOT_VOLUME_GIB, {
          encrypted: true,
          volumeType: ec2.EbsDeviceVolumeType.GP3,
        }),
      },
    ],
    propagateTagsToVolumeOnCreation: true,
    httpTokens: ec2.HttpTokens.REQUIRED,
    httpPutResponseHopLimit: METADATA_HOP_LIMIT,
    // "Unlimited" is the default for this instance family and has no cost ceiling.
    creditSpecification: ec2.CpuCredits.STANDARD,
    init,
    initOptions: {
      configSets: [CONFIG_SET],
      timeout: SETUP_TIMEOUT,
      // No hash of the configuration in the user data: a change must not
      // replace the instance. cfn-hup applies the change to the running host.
      embedFingerprint: false,
    },
    userDataCausesReplacement: false,
  });
  instance.instance.overrideLogicalId(HOST_LOGICAL_ID);

  return { instance, role, address };
};
