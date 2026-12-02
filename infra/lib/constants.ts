import path from "node:path";

/** The CloudFormation stack. The connect script reads the outputs of this stack. */
export const STACK_NAME = "LendloopN8n";

/** Where the stack files are on the instance. The files in `host/` use the same path. */
export const HOST_DIRECTORY = "/opt/lendloop";
export const HOST_SETTINGS_FILE = `${HOST_DIRECTORY}/host.env`;
export const STACK_UNIT = "lendloop-n8n";

export const HTTPS_PORT = 443;
/** Amazon SES accepts SMTP with TLS from the first byte on this port. */
export const SMTPS_PORT = 465;
/** n8n in its container, and on the loopback address of the host for the editor. */
export const N8N_PORT = 5678;
/** The local port of the editor port forward. 5678 is the local n8n of a developer. */
export const EDITOR_FORWARD_PORT = 5679;

export const WEBHOOK_PATH = "/webhook/lendloop/loan-events";
export const HEALTH_PATH = "/healthz";

/** The namespace of the memory and disk metrics that the CloudWatch agent sends. */
export const METRIC_NAMESPACE = "LendLoop/N8nHost";

/**
 * The Docker Compose plugin. Amazon Linux 2023 has no package for it, so the
 * instance downloads this release and checks it against the checksum here.
 * The checksums are from the `.sha256` files of the release.
 */
export const COMPOSE_VERSION = "v5.7.2";
export const COMPOSE_SHA256 = {
  aarch64: "e3afd91588e494ff309fced4ad40c5fa93ababe54c1c2eeffe90865719d8d0db",
  x86_64: "e14235d9c622c5bd57eb8adeed4a0f7308c7f3862e6812dd843f6fe27f1307cc",
} as const;

const INFRA_DIRECTORY = path.resolve(__dirname, "..");
const REPOSITORY_DIRECTORY = path.resolve(INFRA_DIRECTORY, "..");

/** A file in `infra/host/`. cfn-init copies these files to the instance. */
export const hostFile = (name: string): string => path.join(INFRA_DIRECTORY, "host", name);

/**
 * A folder of the repository whose files go to the instance. Only `n8n/init`
 * and `n8n/workflows` do. `n8n/` itself must never be a source: on a
 * developer machine it holds `n8n/.env`, with real local secrets.
 */
export const repositoryDirectory = (relativePath: "n8n/init" | "n8n/workflows"): string =>
  path.join(REPOSITORY_DIRECTORY, relativePath);
