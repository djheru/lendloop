import { CfnOutput, Duration, RemovalPolicy, Stack, Tags, Validations } from "aws-cdk-lib";
import type { StackProps } from "aws-cdk-lib";
import * as logs from "aws-cdk-lib/aws-logs";
import * as route53 from "aws-cdk-lib/aws-route53";
import type { Construct, IConstruct } from "constructs";
import { availabilityZoneOf, convexDeploymentName, n8nHostName } from "./config";
import type { DeploymentConfig } from "./config";
import { EDITOR_FORWARD_PORT, N8N_PORT, WEBHOOK_PATH } from "./constants";
import { createEmail } from "./email";
import { createHost } from "./host";
import { createMonitoring } from "./monitoring";
import { createNetwork } from "./network";
import { createAutomationSecrets } from "./secrets";

export interface N8nStackProps extends StackProps {
  config: DeploymentConfig;
}

const DNS_TTL = Duration.minutes(5);

/** The names of the stack outputs. The connect script reads them. */
export const OUTPUTS = {
  instanceId: "InstanceId",
  webhookUrl: "WebhookUrl",
  webhookSecretArn: "WebhookSecretArn",
  apiSecretArn: "ApiSecretArn",
  convexDeployment: "ConvexDeployment",
  logGroupName: "LogGroupName",
  editorPortForward: "EditorPortForward",
  alarmTopicArn: "AlarmTopicArn",
} as const;

/**
 * n8n for LendLoop on one EC2 instance: the same containers and workflows as
 * in local development, with HTTPS in front and Amazon SES for email.
 *
 * The instance holds nothing that cannot be made again. Convex owns the
 * state, the workflows are in the repository, and the secrets are in Secrets
 * Manager. A new instance builds itself.
 */
export class N8nStack extends Stack {
  private readonly zones: string[];

  /**
   * The zones of the stack come from the settings. The default of the CDK is
   * to ask AWS for them at synthesis, which needs credentials.
   */
  override get availabilityZones(): string[] {
    return this.zones;
  }

  constructor(scope: Construct, id: string, { config, ...props }: N8nStackProps) {
    super(scope, id, {
      description: "LendLoop: n8n workflows on one EC2 instance, with Amazon SES for email",
      ...props,
      env: { account: config.account, region: config.region },
      // The stack holds the secrets and the DNS records. A delete must be a decision.
      terminationProtection: true,
    });
    this.zones = [availabilityZoneOf(config)];
    Tags.of(this).add("project", "lendloop");
    Tags.of(this).add("component", "n8n");

    const hostName = n8nHostName(config);
    const zone = route53.PublicHostedZone.fromPublicHostedZoneAttributes(this, "Zone", {
      hostedZoneId: config.hostedZoneId,
      zoneName: config.zoneName,
    });

    const network = createNetwork(this);
    const secrets = createAutomationSecrets(this);
    const email = createEmail(this, { config, zone, smtpUser: secrets.smtpUser });

    // Container logs and the setup logs of the host.
    const logGroup = new logs.LogGroup(this, "HostLogs", {
      retention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: RemovalPolicy.DESTROY,
    });

    const host = createHost(this, {
      config,
      vpc: network.vpc,
      securityGroup: network.hostSecurityGroup,
      secrets,
      logGroup,
      smtpHost: email.smtpHost,
    });

    new route53.ARecord(this, "HostRecord", {
      zone,
      recordName: config.n8nSubdomain,
      target: route53.RecordTarget.fromIpAddresses(host.address.attrPublicIp),
      ttl: DNS_TTL,
    });

    const monitoring = createMonitoring(this, { config, instance: host.instance, hostName });

    const output = (name: string, value: string, description: string): void => {
      new CfnOutput(this, name, { value, description });
    };
    output(OUTPUTS.instanceId, host.instance.instanceId, "The n8n host. Session Manager needs this ID.");
    output(
      OUTPUTS.webhookUrl,
      `https://${hostName}${WEBHOOK_PATH}`,
      "Convex sends loan events to this address.",
    );
    output(OUTPUTS.webhookSecretArn, secrets.webhookSecret.secretArn, "The secret that signs the webhook.");
    output(OUTPUTS.apiSecretArn, secrets.apiSecret.secretArn, "The secret that signs the calls into Convex.");
    output(OUTPUTS.convexDeployment, convexDeploymentName(config), "The Convex deployment that n8n calls.");
    output(OUTPUTS.logGroupName, logGroup.logGroupName, "Container logs and setup logs of the host.");
    output(OUTPUTS.alarmTopicArn, monitoring.alarmTopic.topicArn, "The alarms publish to this topic.");
    output(
      OUTPUTS.editorPortForward,
      `aws ssm start-session --target ${host.instance.instanceId} --document-name AWS-StartPortForwardingSession ` +
        `--parameters portNumber=${N8N_PORT},localPortNumber=${EDITOR_FORWARD_PORT}`,
      `Opens the n8n editor at http://localhost:${EDITOR_FORWARD_PORT}.`,
    );

    this.acceptKnownFindings(host, network, secrets, monitoring);
  }

  /**
   * cdk-nag checks the stack against the AWS Solutions rules. Each finding
   * below is a decision, with its reason. A finding with no entry here stops
   * `cdk synth`.
   */
  private acceptKnownFindings(
    host: ReturnType<typeof createHost>,
    network: ReturnType<typeof createNetwork>,
    secrets: ReturnType<typeof createAutomationSecrets>,
    monitoring: ReturnType<typeof createMonitoring>,
  ): void {
    const accept = (construct: IConstruct, id: string, reason: string): void => {
      Validations.of(construct).acknowledge({ id, reason });
    };

    accept(
      network.hostSecurityGroup,
      "AwsSolutions-EC23",
      "Port 443 is open to the internet on purpose: Convex has no fixed addresses. Caddy passes one path, and n8n checks an HMAC signature on each request.",
    );
    accept(
      host.instance,
      "AwsSolutions-EC28",
      "Detailed monitoring costs more than it gives here. The status check metrics have a period of one minute without it.",
    );
    accept(
      host.instance,
      "AwsSolutions-EC29",
      "The instance holds no state and builds itself, so replacing it is a normal operation. The stack has termination protection.",
    );
    accept(
      host.role,
      "AwsSolutions-IAM4",
      "AmazonSSMManagedInstanceCore is the policy that AWS maintains for Session Manager, Run Command, and Patch Manager.",
    );
    accept(
      host.role,
      "AwsSolutions-IAM5",
      "PutMetricData has no resource and is held to one namespace by a condition. AssociateAddress names the one Elastic IP address, and the instance side cannot be named before the instance exists.",
    );
    for (const secret of secrets.all) {
      accept(
        secret,
        "AwsSolutions-SMG4",
        "The two shared secrets must change in Convex at the same moment, which a rotation function in AWS cannot do. `npm run connect` rotates them on both sides. The other two are used by this host only.",
      );
    }
    accept(
      monitoring.alarmTopic,
      "AwsSolutions-SNS2",
      "An alarm message names a metric and holds no personal data. CloudWatch cannot publish to a topic that uses the AWS-managed key, and a key of our own costs more than the disk of the instance.",
    );
  }
}
