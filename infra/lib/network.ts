import * as ec2 from "aws-cdk-lib/aws-ec2";
import * as logs from "aws-cdk-lib/aws-logs";
import { RemovalPolicy } from "aws-cdk-lib";
import type { Construct } from "constructs";
import { HTTPS_PORT, SMTPS_PORT } from "./constants";

export interface Network {
  vpc: ec2.Vpc;
  hostSecurityGroup: ec2.SecurityGroup;
}

const VPC_CIDR = "10.42.0.0/24";
const SUBNET_CIDR_MASK = 26;

/**
 * A small network of its own, so the stack depends on nothing that is already
 * in the account. The subnets are public and there is no NAT gateway, which
 * would cost more than the instance.
 */
export const createNetwork = (scope: Construct): Network => {
  const vpc = new ec2.Vpc(scope, "Vpc", {
    ipAddresses: ec2.IpAddresses.cidr(VPC_CIDR),
    // One instance needs one subnet. The stack names the zone.
    maxAzs: 1,
    natGateways: 0,
    subnetConfiguration: [
      {
        name: "public",
        subnetType: ec2.SubnetType.PUBLIC,
        cidrMask: SUBNET_CIDR_MASK,
        // The instance needs an address to reach AWS before it takes its Elastic IP address.
        mapPublicIpOnLaunch: true,
      },
    ],
    // The CDK empties the default security group with a Lambda function.
    // Nothing here uses that group, and this stack has no Lambda function.
    restrictDefaultSecurityGroup: false,
  });

  // Refused connections only: who knocks on a port that is closed.
  vpc.addFlowLog("RejectedTraffic", {
    trafficType: ec2.FlowLogTrafficType.REJECT,
    destination: ec2.FlowLogDestination.toCloudWatchLogs(
      new logs.LogGroup(scope, "RejectedTrafficLog", {
        retention: logs.RetentionDays.ONE_MONTH,
        removalPolicy: RemovalPolicy.DESTROY,
      }),
    ),
  });

  const hostSecurityGroup = new ec2.SecurityGroup(scope, "HostSecurityGroup", {
    vpc,
    description: "LendLoop n8n host: HTTPS in, HTTPS and SMTPS out, no SSH",
    allowAllOutbound: false,
  });
  hostSecurityGroup.addIngressRule(
    ec2.Peer.anyIpv4(),
    ec2.Port.tcp(HTTPS_PORT),
    "Webhook from Convex, health check, certificate authority",
  );
  hostSecurityGroup.addEgressRule(
    ec2.Peer.anyIpv4(),
    ec2.Port.tcp(HTTPS_PORT),
    "AWS APIs, Convex, image registries, certificate authority",
  );
  hostSecurityGroup.addEgressRule(ec2.Peer.anyIpv4(), ec2.Port.tcp(SMTPS_PORT), "Amazon SES SMTP with TLS");

  return { vpc, hostSecurityGroup };
};
