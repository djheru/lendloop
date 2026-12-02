import { Duration } from "aws-cdk-lib";
import * as cloudwatch from "aws-cdk-lib/aws-cloudwatch";
import * as actions from "aws-cdk-lib/aws-cloudwatch-actions";
import type * as ec2 from "aws-cdk-lib/aws-ec2";
import * as route53 from "aws-cdk-lib/aws-route53";
import * as sns from "aws-cdk-lib/aws-sns";
import * as subscriptions from "aws-cdk-lib/aws-sns-subscriptions";
import * as ssm from "aws-cdk-lib/aws-ssm";
import type { Construct } from "constructs";
import type { DeploymentConfig } from "./config";
import { HEALTH_PATH, HTTPS_PORT, METRIC_NAMESPACE } from "./constants";

export interface Monitoring {
  alarmTopic: sns.Topic;
}

export interface MonitoringProps {
  config: DeploymentConfig;
  instance: ec2.Instance;
  /** The public name of n8n. The health check asks this name. */
  hostName: string;
}

/** Route 53 publishes the metrics of every health check in this region only. */
const HEALTH_CHECK_METRIC_REGION = "us-east-1";

const ONE_MINUTE = Duration.minutes(1);
const FIVE_MINUTES = Duration.minutes(5);
const MEMORY_PERCENT_LIMIT = 90;
const DISK_PERCENT_LIMIT = 80;
const CPU_PERCENT_LIMIT = 80;
/**
 * With no credits left, AWS slows the instance down to a fraction of one
 * core. A new instance starts with no credits and earns 24 in an hour, so
 * the alarm asks for a full hour under the floor. A launch does not fire it.
 */
const CPU_CREDIT_FLOOR = 10;
const CPU_CREDIT_PERIODS = 12;
const HEALTH_CHECK_INTERVAL = Duration.seconds(30);
const HEALTH_CHECK_FAILURES = 3;
/** Sunday 09:00 UTC: a quiet hour in the Americas and in Europe. */
const PATCH_SCHEDULE = "cron(0 9 ? * SUN *)";

export const createMonitoring = (
  scope: Construct,
  { config, instance, hostName }: MonitoringProps,
): Monitoring => {
  const alarmTopic = new sns.Topic(scope, "AlarmTopic", {
    displayName: "LendLoop n8n alarms",
    enforceSSL: true,
  });
  if (config.alarmEmail !== undefined) {
    alarmTopic.addSubscription(new subscriptions.EmailSubscription(config.alarmEmail));
  }
  const notify = new actions.SnsAction(alarmTopic);

  const instanceDimension = { InstanceId: instance.instanceId };
  const ec2Metric = (metricName: string, statistic: string, period: Duration): cloudwatch.Metric =>
    new cloudwatch.Metric({
      namespace: "AWS/EC2",
      metricName,
      dimensionsMap: instanceDimension,
      statistic,
      period,
    });
  const agentMetric = (metricName: string): cloudwatch.Metric =>
    new cloudwatch.Metric({
      namespace: METRIC_NAMESPACE,
      metricName,
      dimensionsMap: instanceDimension,
      statistic: "Average",
      period: FIVE_MINUTES,
    });

  // The hardware under the instance failed. AWS moves the instance to other hardware.
  const systemCheck = new cloudwatch.Alarm(scope, "SystemCheckAlarm", {
    alarmDescription:
      "LendLoop n8n: the system status check of the instance fails. AWS recovers the instance.",
    metric: ec2Metric("StatusCheckFailed_System", "Maximum", ONE_MINUTE),
    threshold: 1,
    comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
    evaluationPeriods: 2,
  });
  systemCheck.addAlarmAction(new actions.Ec2Action(actions.Ec2InstanceAction.RECOVER), notify);

  // The operating system does not answer. A restart is the first thing a person would do.
  const instanceCheck = new cloudwatch.Alarm(scope, "InstanceCheckAlarm", {
    alarmDescription: "LendLoop n8n: the instance status check fails. AWS restarts the instance.",
    metric: ec2Metric("StatusCheckFailed_Instance", "Maximum", ONE_MINUTE),
    threshold: 1,
    comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
    evaluationPeriods: 3,
  });
  instanceCheck.addAlarmAction(new actions.Ec2Action(actions.Ec2InstanceAction.REBOOT), notify);

  const warnings: cloudwatch.Alarm[] = [
    new cloudwatch.Alarm(scope, "MemoryAlarm", {
      alarmDescription: `LendLoop n8n: memory use is above ${MEMORY_PERCENT_LIMIT} percent.`,
      metric: agentMetric("mem_used_percent"),
      threshold: MEMORY_PERCENT_LIMIT,
      evaluationPeriods: 3,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    }),
    new cloudwatch.Alarm(scope, "DiskAlarm", {
      alarmDescription: `LendLoop n8n: the root volume is more than ${DISK_PERCENT_LIMIT} percent full.`,
      metric: agentMetric("disk_used_percent"),
      threshold: DISK_PERCENT_LIMIT,
      evaluationPeriods: 1,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    }),
    new cloudwatch.Alarm(scope, "CpuAlarm", {
      alarmDescription: `LendLoop n8n: processor use is above ${CPU_PERCENT_LIMIT} percent for 15 minutes.`,
      metric: ec2Metric("CPUUtilization", "Average", FIVE_MINUTES),
      threshold: CPU_PERCENT_LIMIT,
      evaluationPeriods: 3,
    }),
    new cloudwatch.Alarm(scope, "CpuCreditAlarm", {
      alarmDescription:
        "LendLoop n8n: the processor credits are almost gone for one hour. The instance is slow.",
      metric: ec2Metric("CPUCreditBalance", "Minimum", FIVE_MINUTES),
      threshold: CPU_CREDIT_FLOOR,
      comparisonOperator: cloudwatch.ComparisonOperator.LESS_THAN_THRESHOLD,
      evaluationPeriods: CPU_CREDIT_PERIODS,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    }),
  ];

  // The status checks of EC2 say nothing about Caddy, the certificate, or n8n.
  // This check asks the public address, the way Convex does.
  if (config.region === HEALTH_CHECK_METRIC_REGION) {
    const healthCheck = new route53.HealthCheck(scope, "WebhookHealthCheck", {
      type: route53.HealthCheckType.HTTPS,
      fqdn: hostName,
      port: HTTPS_PORT,
      resourcePath: HEALTH_PATH,
      requestInterval: HEALTH_CHECK_INTERVAL,
      failureThreshold: HEALTH_CHECK_FAILURES,
    });
    // After the instance reported that n8n runs. A check that starts earlier
    // fails for the whole setup time and fires its alarm on a first deployment.
    healthCheck.node.addDependency(instance);
    warnings.push(
      new cloudwatch.Alarm(scope, "HealthCheckAlarm", {
        alarmDescription: `LendLoop n8n: https://${hostName}${HEALTH_PATH} does not answer.`,
        metric: new cloudwatch.Metric({
          namespace: "AWS/Route53",
          metricName: "HealthCheckStatus",
          dimensionsMap: { HealthCheckId: healthCheck.healthCheckId },
          statistic: "Minimum",
          period: ONE_MINUTE,
        }),
        threshold: 1,
        comparisonOperator: cloudwatch.ComparisonOperator.LESS_THAN_THRESHOLD,
        evaluationPeriods: 3,
        treatMissingData: cloudwatch.TreatMissingData.BREACHING,
      }),
    );
  }
  for (const alarm of warnings) alarm.addAlarmAction(notify);

  // Security updates of the operating system, one time each week, with a restart if one is needed.
  new ssm.CfnAssociation(scope, "WeeklyPatching", {
    name: "AWS-RunPatchBaseline",
    associationName: "lendloop-n8n-weekly-patching",
    targets: [{ key: "InstanceIds", values: [instance.instanceId] }],
    scheduleExpression: PATCH_SCHEDULE,
    // Not at once when the association is made: that would restart a host that has just started.
    applyOnlyAtCronInterval: true,
    parameters: { Operation: ["Install"], RebootOption: ["RebootIfNeeded"] },
  });

  return { alarmTopic };
};
