import * as iam from "aws-cdk-lib/aws-iam";
import * as route53 from "aws-cdk-lib/aws-route53";
import * as ses from "aws-cdk-lib/aws-ses";
import type { Construct } from "constructs";
import { emailFromAddress } from "./config";
import type { DeploymentConfig } from "./config";

export interface EmailSetup {
  /** The SMTP endpoint of Amazon SES in the region of the stack. */
  smtpHost: string;
}

export interface EmailProps {
  config: DeploymentConfig;
  zone: route53.IPublicHostedZone;
  /** The IAM user whose access key is the SMTP login. */
  smtpUser: iam.User;
}

const MAIL_FROM_SUBDOMAIN = "bounce";
// Reports only, no action on a failed check. A stricter policy is a decision for the whole domain.
const DMARC_POLICY = "v=DMARC1; p=none;";

/**
 * Lets Amazon SES send for the domain. The DKIM records go into the hosted
 * zone, so a receiving server can check that the email is from the domain.
 *
 * A new AWS account sends to verified addresses only (the SES sandbox). AWS
 * lifts that limit on request. See docs/n8n-on-aws.md.
 */
export const createEmail = (scope: Construct, { config, zone, smtpUser }: EmailProps): EmailSetup => {
  const identity = new ses.EmailIdentity(scope, "EmailIdentity", {
    identity: ses.Identity.publicHostedZone(zone),
    // The bounce address is in the domain too, so SPF passes for the domain.
    mailFromDomain: `${MAIL_FROM_SUBDOMAIN}.${config.zoneName}`,
  });

  // An SMTP login needs this one action. The condition holds the key to one sender address.
  smtpUser.addToPolicy(
    new iam.PolicyStatement({
      actions: ["ses:SendRawEmail"],
      resources: [identity.emailIdentityArn],
      conditions: { StringEquals: { "ses:FromAddress": emailFromAddress(config) } },
    }),
  );

  if (config.createDmarcRecord) {
    new route53.TxtRecord(scope, "DmarcRecord", { zone, recordName: "_dmarc", values: [DMARC_POLICY] });
  }

  return { smtpHost: `email-smtp.${config.region}.amazonaws.com` };
};
