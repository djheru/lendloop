import { existsSync, readFileSync } from "node:fs";
import { z } from "zod";

/**
 * The settings of one deployment. They are in `deployment.json`, which is not
 * in the repository: it names an AWS account. `deployment.example.json` shows
 * every field.
 */

const httpsOrigin = (name: string) =>
  z.url({ protocol: /^https$/, error: `${name} must start with https://` }).refine((value) => {
    const url = new URL(value);
    return url.pathname === "/" && url.search === "" && url.hash === "";
  }, `${name} must not have a path, a query string, or a fragment`);

const isTimeZone = (value: string): boolean => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
};

export const deploymentConfigSchema = z.strictObject({
  /** The AWS account of the instance and of the hosted zone. */
  account: z.string().regex(/^\d{12}$/, "account must be a 12-digit AWS account ID"),
  region: z.string().regex(/^[a-z]{2}(-[a-z]+)+-\d$/, "region must be an AWS region, such as us-east-1"),
  /** The Route 53 public hosted zone of `zoneName`. */
  hostedZoneId: z.string().regex(/^Z[A-Z0-9]+$/, "hostedZoneId must be a Route 53 hosted zone ID"),
  zoneName: z.string().regex(/^([a-z0-9-]+\.)+[a-z]{2,}$/, "zoneName must be a domain name"),
  /** n8n answers on this name in the zone. */
  n8nSubdomain: z
    .string()
    .regex(/^[a-z0-9-]+$/)
    .default("n8n"),
  /** The address of the app. It is the link in the emails. */
  appUrl: httpsOrigin("appUrl"),
  /** The HTTP actions address of the Convex production deployment. */
  convexSiteUrl: httpsOrigin("convexSiteUrl"),
  /** The sender of the emails: `emailFromName <emailFromLocalPart@zoneName>`. */
  emailFromName: z
    .string()
    .regex(/^[\p{L}\p{N} .-]+$/u)
    .default("LendLoop"),
  emailFromLocalPart: z
    .string()
    .regex(/^[a-z0-9._-]+$/)
    .default("no-reply"),
  /** The time zone of the neighborhood. The overdue reminders run at 09:00 in this zone. */
  timezone: z.string().refine(isTimeZone, "timezone must be an IANA time zone name"),
  /** Alarms go to this address. Without it, the alarms exist and nobody gets a message. */
  alarmEmail: z.email().optional(),
  instanceType: z
    .string()
    .regex(/^[a-z0-9-]+\.[a-z0-9]+$/)
    .default("t4g.small"),
  /** The zone of the one subnet. Without it, the first zone of the region: `<region>a`. */
  availabilityZone: z
    .string()
    .regex(/^[a-z]{2}(-[a-z]+)+-\d[a-z]$/)
    .optional(),
  /**
   * An Amazon Linux 2023 image for the instance type. Without it, each
   * deployment takes the newest image, and a new image replaces the instance.
   */
  amiId: z
    .string()
    .regex(/^ami-[0-9a-f]{8,17}$/)
    .optional(),
  /** Creates `_dmarc.<zoneName>`. Leave it off if the zone has that record. */
  createDmarcRecord: z.boolean().default(false),
});

/** A type alias, because the shape comes from the schema. */
export type DeploymentConfig = z.infer<typeof deploymentConfigSchema>;

const FIRST_ZONE_SUFFIX = "a";

export const availabilityZoneOf = (config: DeploymentConfig): string =>
  config.availabilityZone ?? `${config.region}${FIRST_ZONE_SUFFIX}`;

export const n8nHostName = (config: DeploymentConfig): string => `${config.n8nSubdomain}.${config.zoneName}`;

export const emailFromAddress = (config: DeploymentConfig): string =>
  `${config.emailFromLocalPart}@${config.zoneName}`;

/** The name of the Convex deployment, which is the first label of its address. */
export const convexDeploymentName = (config: DeploymentConfig): string =>
  new URL(config.convexSiteUrl).hostname.replace(/\..*$/, "");

export const parseDeploymentConfig = (value: unknown): DeploymentConfig => {
  const result = deploymentConfigSchema.safeParse(value);
  if (!result.success) {
    const problems = result.error.issues.map(
      (issue) => `  - ${issue.path.join(".") || "(file)"}: ${issue.message}`,
    );
    throw new Error(`The deployment settings are not valid:\n${problems.join("\n")}`);
  }
  return result.data;
};

export const loadDeploymentConfig = (filePath: string): DeploymentConfig => {
  if (!existsSync(filePath)) {
    throw new Error(
      `${filePath} does not exist. Copy deployment.example.json to deployment.json and fill it in. See docs/n8n-on-aws.md.`,
    );
  }
  return parseDeploymentConfig(JSON.parse(readFileSync(filePath, "utf8")));
};
