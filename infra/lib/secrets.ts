import { SecretValue } from "aws-cdk-lib";
import * as iam from "aws-cdk-lib/aws-iam";
import * as secretsmanager from "aws-cdk-lib/aws-secretsmanager";
import type { Construct } from "constructs";

export interface AutomationSecrets {
  /** Encrypts the n8n database. AWS makes it, and it never leaves AWS. */
  encryptionKey: secretsmanager.Secret;
  /** Convex signs the loan event webhook with it. The connect script sets the real value. */
  webhookSecret: secretsmanager.Secret;
  /** n8n signs its calls into Convex with it. The connect script sets the real value. */
  apiSecret: secretsmanager.Secret;
  /** The access key of the IAM user that sends email through Amazon SES. */
  smtpCredentials: secretsmanager.Secret;
  smtpUser: iam.User;
  all: secretsmanager.Secret[];
}

const SECRET_LENGTH = 64;

/**
 * 64 characters from 0-9 and a-f, like `openssl rand -hex 32`. The n8n init
 * script refuses a value that starts with a word such as "replace", and
 * Docker Compose changes a value that holds "$". Hex has neither problem.
 */
const hexSecret: secretsmanager.SecretStringGenerator = {
  passwordLength: SECRET_LENGTH,
  excludePunctuation: true,
  excludeUppercase: true,
  excludeCharacters: "ghijklmnopqrstuvwxyz",
  includeSpace: false,
};

export const createAutomationSecrets = (scope: Construct): AutomationSecrets => {
  const encryptionKey = new secretsmanager.Secret(scope, "EncryptionKey", {
    description: "LendLoop n8n: key that encrypts the credentials in the n8n database",
    generateSecretString: hexSecret,
  });

  // Convex must hold the same two values. AWS makes a first value, so that
  // n8n can start. `npm run connect` then writes one new value to both sides.
  const webhookSecret = new secretsmanager.Secret(scope, "WebhookSecret", {
    description: "LendLoop n8n: HMAC secret of the loan event webhook, same value as in Convex",
    generateSecretString: hexSecret,
  });
  const apiSecret = new secretsmanager.Secret(scope, "ApiSecret", {
    description: "LendLoop n8n: HMAC secret of the calls from n8n into Convex, same value as in Convex",
    generateSecretString: hexSecret,
  });

  // Amazon SES takes SMTP logins from an IAM user only. The instance turns
  // the secret access key into the SMTP password when it starts.
  const smtpUser = new iam.User(scope, "SmtpUser");
  const smtpAccessKey = new iam.AccessKey(scope, "SmtpAccessKey", { user: smtpUser });
  const smtpCredentials = new secretsmanager.Secret(scope, "SmtpCredentials", {
    description: "LendLoop n8n: access key of the IAM user that sends email through Amazon SES",
    secretObjectValue: {
      // The ID of an access key is not a secret.
      accessKeyId: SecretValue.unsafePlainText(smtpAccessKey.accessKeyId),
      secretAccessKey: smtpAccessKey.secretAccessKey,
    },
  });

  return {
    encryptionKey,
    webhookSecret,
    apiSecret,
    smtpCredentials,
    smtpUser,
    all: [encryptionKey, webhookSecret, apiSecret, smtpCredentials],
  };
};
