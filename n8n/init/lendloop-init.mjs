// Helper for import.sh and export.sh. Runs with the Node.js runtime of the n8n image.
// It never prints the value of an environment variable.
//
//   node lendloop-init.mjs check-env
//   node lendloop-init.mjs state <workflows dir> <init dir>
//   node lendloop-init.mjs workflow-ids <workflows dir>
//   node lendloop-init.mjs credentials <output file>
//   node lendloop-init.mjs render <workflows dir> <output dir>
//   node lendloop-init.mjs clean-export <export dir> <workflows dir>
import { createHmac } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const MIN_SECRET_LENGTH = 32;
const PLACEHOLDER_PATTERN = /^(replace|change|example|todo)/i;
const TOKEN_PATTERN = /\$\{LENDLOOP_[A-Z_]+\}/;
const SETTINGS_NODE_NAME = "Settings";
const SETTINGS_NODE_TYPE = "n8n-nodes-base.set";
const PRIVATE_FILE_MODE = 0o600;
const JSON_INDENT = 2;

const stripTrailingSlashes = (value) => value.replace(/\/+$/, "");

// Non-secret deployment settings. The committed workflows hold the token.
// The import writes the value from the environment into the "Settings" node.
const SETTINGS = [
  { field: "apiBaseUrl", variable: "LENDLOOP_API_BASE_URL", normalize: stripTrailingSlashes },
  { field: "appUrl", variable: "LENDLOOP_APP_URL", normalize: stripTrailingSlashes },
  { field: "emailFrom", variable: "LENDLOOP_EMAIL_FROM", normalize: (value) => value },
];

const SECRET_VARIABLES = ["N8N_ENCRYPTION_KEY", "LENDLOOP_WEBHOOK_SECRET", "LENDLOOP_API_SECRET"];
const OPTIONAL_SECRET_VARIABLES = ["LENDLOOP_SMTP_PASSWORD"];
const URL_VARIABLES = ["LENDLOOP_API_BASE_URL", "LENDLOOP_APP_URL"];
const REQUIRED_VARIABLES = [
  ...SECRET_VARIABLES,
  ...URL_VARIABLES,
  "LENDLOOP_EMAIL_FROM",
  "LENDLOOP_SMTP_HOST",
  "LENDLOOP_SMTP_PORT",
];
// Every variable that changes what the import writes. A change starts a new import.
const STATE_VARIABLES = [
  ...REQUIRED_VARIABLES,
  "LENDLOOP_SMTP_SECURE",
  "LENDLOOP_SMTP_USER",
  "LENDLOOP_SMTP_PASSWORD",
];

const env = (name) => (process.env[name] ?? "").trim();

const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]", "host.docker.internal"];
// A name without a dot is a container or service name on a private network.
const isLocalHost = (hostname) => LOCAL_HOSTS.includes(hostname) || !hostname.includes(".");
const token = (variable) => `\${${variable}}`;

const fail = (message) => {
  console.error(`[lendloop-init] ${message}`);
  process.exit(1);
};

const listWorkflowFiles = (directory) =>
  readdirSync(directory)
    .filter((fileName) => fileName.endsWith(".json"))
    .sort();

const readJson = (filePath) => JSON.parse(readFileSync(filePath, "utf8"));

const writeJson = (filePath, value, mode) =>
  writeFileSync(
    filePath,
    `${JSON.stringify(value, null, JSON_INDENT)}\n`,
    mode === undefined ? {} : { mode },
  );

const readWorkflows = (directory) =>
  listWorkflowFiles(directory).map((fileName) => ({
    fileName,
    workflow: readJson(join(directory, fileName)),
  }));

const settingsNodes = (workflow) =>
  workflow.nodes.filter((node) => node.name === SETTINGS_NODE_NAME && node.type === SETTINGS_NODE_TYPE);

const settingsAssignments = (workflow) =>
  settingsNodes(workflow).flatMap((node) => node.parameters?.assignments?.assignments ?? []);

const checkEnv = () => {
  const problems = [];
  for (const name of REQUIRED_VARIABLES) {
    if (env(name) === "") problems.push(`${name} is not set`);
  }
  for (const name of [...SECRET_VARIABLES, ...OPTIONAL_SECRET_VARIABLES]) {
    if (env(name) !== "" && PLACEHOLDER_PATTERN.test(env(name)))
      problems.push(`${name} still has the placeholder value`);
  }
  for (const name of SECRET_VARIABLES) {
    if (env(name) !== "" && env(name).length < MIN_SECRET_LENGTH) {
      problems.push(`${name} is shorter than ${MIN_SECRET_LENGTH} characters`);
    }
  }
  if (
    env("LENDLOOP_WEBHOOK_SECRET") !== "" &&
    env("LENDLOOP_WEBHOOK_SECRET") === env("LENDLOOP_API_SECRET")
  ) {
    problems.push("LENDLOOP_WEBHOOK_SECRET and LENDLOOP_API_SECRET must be different");
  }
  for (const name of URL_VARIABLES) {
    if (env(name) === "") continue;
    let url;
    try {
      url = new URL(env(name));
    } catch {
      problems.push(`${name} is not a URL`);
      continue;
    }
    if (!["http:", "https:"].includes(url.protocol))
      problems.push(`${name} must start with http:// or https://`);
    // Signed requests and the list of recipients travel to this address. Plain
    // http is for a machine-local address or a container name only.
    if (url.protocol === "http:" && !isLocalHost(url.hostname)) {
      problems.push(`${name} must use https:// for a host that is not local`);
    }
    if (url.search !== "" || url.hash !== "")
      problems.push(`${name} must not have a query string or a fragment`);
  }
  // The signed string holds the request path. A path prefix in the base URL breaks the signature.
  if (URL.canParse(env("LENDLOOP_API_BASE_URL")) && new URL(env("LENDLOOP_API_BASE_URL")).pathname !== "/") {
    problems.push("LENDLOOP_API_BASE_URL must not have a path");
  }
  if (env("LENDLOOP_SMTP_PORT") !== "" && !/^[0-9]{1,5}$/.test(env("LENDLOOP_SMTP_PORT"))) {
    problems.push("LENDLOOP_SMTP_PORT is not a port number");
  }
  if (!["", "true", "false"].includes(env("LENDLOOP_SMTP_SECURE"))) {
    problems.push("LENDLOOP_SMTP_SECURE must be true or false");
  }
  if (env("GENERIC_TIMEZONE") !== "") {
    try {
      new Intl.DateTimeFormat("en", { timeZone: env("GENERIC_TIMEZONE") });
    } catch {
      problems.push("GENERIC_TIMEZONE is not an IANA time zone name");
    }
  }
  if (problems.length > 0) {
    fail(`n8n/.env is not complete:\n${problems.map((problem) => `  - ${problem}`).join("\n")}`);
  }
};

// Fingerprint of everything the import depends on. It is an HMAC, so the state
// file in the n8n volume shows nothing about the secrets.
const state = (workflowsDirectory, initDirectory) => {
  const hmac = createHmac("sha256", env("N8N_ENCRYPTION_KEY"));
  for (const name of STATE_VARIABLES) hmac.update(`${name}=${env(name)}\n`);
  const initFiles = readdirSync(initDirectory)
    .filter((fileName) => /\.(sh|mjs)$/.test(fileName))
    .sort();
  const files = [
    ...listWorkflowFiles(workflowsDirectory).map((fileName) => join(workflowsDirectory, fileName)),
    ...initFiles.map((fileName) => join(initDirectory, fileName)),
  ];
  for (const filePath of files) hmac.update(`${filePath}\n`).update(readFileSync(filePath));
  console.log(hmac.digest("hex"));
};

const workflowIds = (workflowsDirectory) => {
  for (const { fileName, workflow } of readWorkflows(workflowsDirectory)) {
    if (typeof workflow.id !== "string" || workflow.id === "") fail(`${fileName} has no workflow id`);
    console.log(workflow.id);
  }
};

// Credentials are created here, from the environment. They are not in the repository.
// n8n encrypts the "data" object with N8N_ENCRYPTION_KEY during the import.
const credentials = (outputFile) => {
  const smtpUser = env("LENDLOOP_SMTP_USER");
  const smtpPassword = env("LENDLOOP_SMTP_PASSWORD");
  writeJson(
    outputFile,
    [
      {
        id: "lendloop-webhook-hmac",
        name: "LendLoop webhook HMAC secret",
        type: "crypto",
        data: { hmacSecret: env("LENDLOOP_WEBHOOK_SECRET") },
      },
      {
        id: "lendloop-api-hmac",
        name: "LendLoop API HMAC secret",
        type: "crypto",
        data: { hmacSecret: env("LENDLOOP_API_SECRET") },
      },
      {
        id: "lendloop-smtp",
        name: "LendLoop SMTP",
        type: "smtp",
        data: {
          host: env("LENDLOOP_SMTP_HOST"),
          port: Number(env("LENDLOOP_SMTP_PORT")),
          secure: env("LENDLOOP_SMTP_SECURE") === "true",
          ...(smtpUser === "" ? {} : { user: smtpUser }),
          ...(smtpPassword === "" ? {} : { password: smtpPassword }),
        },
      },
    ],
    PRIVATE_FILE_MODE,
  );
};

const render = (workflowsDirectory, outputDirectory) => {
  mkdirSync(outputDirectory, { recursive: true });
  for (const { fileName, workflow } of readWorkflows(workflowsDirectory)) {
    for (const assignment of settingsAssignments(workflow)) {
      const setting = SETTINGS.find(({ field }) => field === assignment.name);
      if (setting) assignment.value = setting.normalize(env(setting.variable));
    }
    const rendered = JSON.stringify(workflow, null, JSON_INDENT);
    if (TOKEN_PATTERN.test(rendered)) {
      fail(
        `${fileName} has a \${LENDLOOP_...} token outside the "${SETTINGS_NODE_NAME}" node. Only that node is filled in.`,
      );
    }
    writeFileSync(join(outputDirectory, fileName), `${rendered}\n`);
  }
};

// Turns "n8n export:workflow" output back into the committed form: no instance
// data, no pinned data, and the deployment settings as tokens again.
const cleanExport = (exportDirectory, workflowsDirectory) => {
  const fileNameById = new Map(
    readWorkflows(workflowsDirectory).map(({ fileName, workflow }) => [workflow.id, fileName]),
  );
  const secrets = [...SECRET_VARIABLES, ...OPTIONAL_SECRET_VARIABLES]
    .map(env)
    .filter((value) => value !== "");
  for (const exportedFile of listWorkflowFiles(exportDirectory)) {
    const exported = readJson(join(exportDirectory, exportedFile));
    const workflow = Array.isArray(exported) ? exported[0] : exported;
    const fileName = fileNameById.get(workflow.id);
    if (!fileName) {
      console.log(
        `[lendloop-export] skipped "${workflow.name}" (${workflow.id}): no file in n8n/workflows has this id`,
      );
      continue;
    }
    for (const assignment of settingsAssignments(workflow)) {
      const setting = SETTINGS.find(({ field }) => field === assignment.name);
      if (setting) assignment.value = token(setting.variable);
    }
    const cleaned = {
      name: workflow.name,
      nodes: workflow.nodes,
      connections: workflow.connections,
      active: false,
      settings: workflow.settings ?? {},
      id: workflow.id,
    };
    const text = JSON.stringify(cleaned, null, JSON_INDENT);
    if (secrets.some((secret) => text.includes(secret))) {
      fail(
        `"${workflow.name}" contains a secret value from n8n/.env. The file was not written. Move the value into a credential.`,
      );
    }
    writeFileSync(join(workflowsDirectory, fileName), `${text}\n`);
    console.log(`[lendloop-export] wrote n8n/workflows/${fileName}`);
  }
};

const [command, ...args] = process.argv.slice(2);
const commands = {
  "check-env": checkEnv,
  state,
  "workflow-ids": workflowIds,
  credentials,
  render,
  "clean-export": cleanExport,
};
if (!commands[command]) fail(`unknown command "${command ?? ""}"`);
commands[command](...args);
