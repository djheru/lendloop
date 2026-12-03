import { createHmac } from "node:crypto";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { hostFile, repositoryDirectory } from "../lib/constants";

/**
 * The files in `host/` run on the instance, where no test runs. These tests
 * read them, and they run the one script that has logic, with a stand-in for
 * the AWS CLI.
 *
 * `runProgram` is in a second file, because the lint hook of the Convex
 * plugin refuses the import that it needs in a file that it reads as Convex code.
 */
import { runProgram } from "./run-program";

const read = (name: string): string => readFileSync(hostFile(name), "utf8");

/** The lines of one service in the Compose file. */
const service = (compose: string, name: string): string => {
  const start = compose.indexOf(`\n  ${name}:\n`);
  const rest = compose.slice(start + 1);
  const next = rest.slice(1).search(/\n {2}[a-z0-9-]+:\n|\nvolumes:\n/);
  return next === -1 ? rest : rest.slice(0, next + 1);
};

describe("the Compose file of the host", () => {
  const compose = read("docker-compose.yml");

  it("pins both images by digest", () => {
    const images = compose.split("\n").filter((line) => /^\s*(image:|x-n8n-image:)/.test(line));
    const pinned = images.filter((line) => !line.includes("*n8n-image"));
    expect(pinned).toHaveLength(2);
    for (const line of pinned) expect(line).toMatch(/:[\w.-]+@sha256:[0-9a-f]{64}$/);
  });

  it("publishes port 443 to the internet and the editor to the loopback address only", () => {
    const published = [...compose.matchAll(/^\s+- "([\d.:]+)"$/gm)].map((match) => match[1]);
    expect(published).toEqual(["127.0.0.1:5678:5678", "443:443"]);
  });

  it("gives the long-running n8n container the encryption key file and no other", () => {
    expect(service(compose, "n8n")).toContain("env_file: /run/lendloop/n8n.env");
    expect(service(compose, "n8n")).not.toContain("init.env");
    expect(service(compose, "caddy")).not.toContain("env_file");
  });

  it("keeps the init container out of a normal start", () => {
    expect(service(compose, "n8n-init")).toContain('profiles: ["init"]');
    expect(service(compose, "n8n-init")).toContain("env_file: /run/lendloop/init.env");
  });

  it("does not save a successful execution, and blocks the environment in workflows", () => {
    const n8n = service(compose, "n8n");
    expect(n8n).toContain("EXECUTIONS_DATA_SAVE_ON_SUCCESS: none");
    expect(n8n).toContain('N8N_BLOCK_ENV_ACCESS_IN_NODE: "true"');
  });

  it("gets no workflow that saves a successful execution in spite of that setting", () => {
    // n8n lets a setting of a workflow win over the setting of the instance.
    const directory = repositoryDirectory("n8n/workflows");
    const files = readdirSync(directory).filter((name) => name.endsWith(".json"));
    expect(files).toHaveLength(3);

    for (const name of files) {
      const workflow = JSON.parse(readFileSync(path.join(directory, name), "utf8")) as {
        settings: Record<string, unknown>;
      };
      expect(workflow.settings, name).not.toHaveProperty("saveDataSuccessExecution");
      // A failed execution must stay visible, on the instance and in local development.
      expect(workflow.settings.saveDataErrorExecution, name).toBe("all");
    }
  });

  it("does not let a CloudWatch outage stop a container", () => {
    expect(compose.match(/driver: awslogs/g)).toHaveLength(3);
    expect(compose.match(/mode: non-blocking/g)).toHaveLength(3);
  });
});

describe("the Caddy configuration", () => {
  const caddyfile = read("Caddyfile");

  it("passes two things to n8n: the webhook as POST, and the health path", () => {
    expect(caddyfile.match(/reverse_proxy n8n:5678/g)).toHaveLength(2);
    expect(caddyfile).toMatch(/@webhook \{\s+method POST\s+path \/webhook\/lendloop\/\*\s+\}/);
    expect(caddyfile).toMatch(/@health \{\s+method GET HEAD\s+path \/healthz\s+\}/);
  });

  it("answers 404 for every other address, the n8n editor included", () => {
    expect(caddyfile).toMatch(/handle \{\s+respond 404\s+\}/);
  });

  it("needs port 443 only: no redirect listener and no HTTP challenge", () => {
    expect(caddyfile).toContain("auto_https disable_redirects");
    expect(caddyfile).toContain("disable_http_challenge");
    expect(caddyfile).toContain("admin off");
  });

  it("limits the body of a webhook request", () => {
    expect(caddyfile).toMatch(/request_body \{\s+max_size 64KB\s+\}/);
  });
});

describe("the systemd unit", () => {
  const unit = read("lendloop-n8n.service");
  const commands = unit.split("\n").filter((line) => /^Exec/.test(line));

  it("reads the secrets, runs the init container, and then starts the containers", () => {
    expect(commands.map((line) => line.split("=")[0])).toEqual([
      "ExecStartPre",
      "ExecStartPre",
      "ExecStart",
      "ExecStartPost",
      "ExecStop",
    ]);
    expect(commands[0]).toContain("render-env.py");
    expect(commands[1]).toContain("--profile init run --rm n8n-init");
    expect(commands[2]).toContain("up --detach --remove-orphans --wait");
  });

  it("keeps the secret files in memory, for root only, and removes the file of the init container", () => {
    expect(unit).toContain("RuntimeDirectory=lendloop");
    expect(unit).toContain("RuntimeDirectoryMode=0700");
    expect(commands[3]).toContain("rm -f /run/lendloop/init.env");
  });
});

describe("the shell scripts", () => {
  it.each(["associate-address.sh", "install-compose.sh"])(
    "%s has no syntax error and stops at the first error",
    (name) => {
      expect(runProgram("bash", ["-n", hostFile(name)]).status).toBe(0);
      expect(read(name)).toContain("set -euo pipefail");
    },
  );

  it("install-compose.sh accepts a download only with the expected checksum", () => {
    const script = read("install-compose.sh");
    expect(script.indexOf('has_expected_checksum "$download"')).toBeLessThan(script.indexOf("install -D"));
    expect(script).toContain("sha256sum --check --status");
  });
});

describe("render-env.py", () => {
  const SECRET_ACCESS_KEY = "test-secret-access-key-not-a-real-one";
  const SETTINGS = [
    "AWS_REGION=us-east-1",
    "LENDLOOP_API_BASE_URL=https://happy-otter-123.convex.site",
    "LENDLOOP_APP_URL=https://www.example.com",
    "LENDLOOP_EMAIL_FROM=LendLoop <no-reply@example.com>",
    "LENDLOOP_SMTP_HOST=email-smtp.us-east-1.amazonaws.com",
    "LENDLOOP_SMTP_PORT=465",
    "LENDLOOP_SMTP_SECURE=true",
    "GENERIC_TIMEZONE=America/New_York",
    "SECRET_ID_ENCRYPTION_KEY=enc",
    "SECRET_ID_WEBHOOK=hook",
    "SECRET_ID_API=api",
    "SECRET_ID_SMTP=smtp",
  ];

  /** A stand-in for the AWS CLI. It answers with fixed values, so no real secret is in a test. */
  const fakeAws = (smtpAnswer: string): string =>
    [
      "#!/bin/bash",
      'id=""; while [ $# -gt 0 ]; do [ "$1" = "--secret-id" ] && id="$2"; shift; done',
      'case "$id" in',
      `  enc) echo "${"a".repeat(64)}" ;;`,
      `  hook) echo "${"b".repeat(64)}" ;;`,
      `  api) echo "${"c".repeat(64)}" ;;`,
      `  smtp) printf '%s\\n' '${smtpAnswer}' ;;`,
      '  *) echo "ResourceNotFoundException: no secret $id" >&2; exit 254 ;;',
      "esac",
      "",
    ].join("\n");

  const render = (settings: string[] = SETTINGS, smtpAnswer?: string) => {
    const directory = mkdtempSync(path.join(tmpdir(), "lendloop-render-"));
    const [bin, runtime] = [path.join(directory, "bin"), path.join(directory, "run")];
    mkdirSync(bin);
    mkdirSync(runtime);
    writeFileSync(
      path.join(bin, "aws"),
      fakeAws(
        smtpAnswer ??
          JSON.stringify({ accessKeyId: "TEST-ACCESS-KEY-ID", secretAccessKey: SECRET_ACCESS_KEY }),
      ),
    );
    chmodSync(path.join(bin, "aws"), 0o755);
    const settingsFile = path.join(directory, "host.env");
    writeFileSync(settingsFile, `${settings.join("\n")}\n`);

    const result = runProgram("python3", [hostFile("render-env.py"), settingsFile], {
      PATH: `${bin}:${process.env.PATH ?? ""}`,
      RUNTIME_DIRECTORY: runtime,
    });
    const values = (name: string): Map<string, string> =>
      new Map(
        readFileSync(path.join(runtime, name), "utf8")
          .split("\n")
          .filter(Boolean)
          .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]),
      );
    return { ...result, runtime, values };
  };

  /** The Amazon SES algorithm, written a second time, in another language. */
  const sesSmtpPassword = (secretAccessKey: string, region: string): string => {
    const sign = (key: Buffer | string, message: string): Buffer =>
      createHmac("sha256", key).update(message).digest();
    const steps = ["11111111", region, "ses", "aws4_request", "SendRawEmail"];
    const signature = steps.reduce<Buffer | string>((key, step) => sign(key, step), `AWS4${secretAccessKey}`);
    return Buffer.concat([Buffer.from([0x04]), signature as Buffer]).toString("base64");
  };

  it("gives the init container every setting and every secret", () => {
    const { status, values } = render();
    expect(status).toBe(0);
    expect(Object.fromEntries(values("init.env"))).toMatchObject({
      N8N_ENCRYPTION_KEY: "a".repeat(64),
      LENDLOOP_WEBHOOK_SECRET: "b".repeat(64),
      LENDLOOP_API_SECRET: "c".repeat(64),
      LENDLOOP_EMAIL_FROM: "LendLoop <no-reply@example.com>",
      LENDLOOP_SMTP_USER: "TEST-ACCESS-KEY-ID",
      LENDLOOP_SMTP_PORT: "465",
      GENERIC_TIMEZONE: "America/New_York",
    });
  });

  it("gives the n8n container the encryption key and nothing else", () => {
    expect([...render().values("n8n.env")]).toEqual([["N8N_ENCRYPTION_KEY", "a".repeat(64)]]);
  });

  it("turns the access key into the SMTP password that Amazon SES expects", () => {
    expect(render().values("init.env").get("LENDLOOP_SMTP_PASSWORD")).toBe(
      sesSmtpPassword(SECRET_ACCESS_KEY, "us-east-1"),
    );
  });

  it("writes files that only their owner can read, and prints no secret", () => {
    const { runtime, stdout, stderr } = render();
    for (const name of ["init.env", "n8n.env"]) {
      expect(statSync(path.join(runtime, name)).mode & 0o777).toBe(0o600);
    }
    expect(`${stdout}${stderr}`).not.toMatch(/a{64}|b{64}|c{64}|test-secret-access-key/);
  });

  it("stops and names the setting that is missing", () => {
    const { status, stderr } = render(SETTINGS.filter((line) => !line.startsWith("SECRET_ID_API=")));
    expect(status).toBe(1);
    expect(stderr).toContain("has no value for: SECRET_ID_API");
  });

  it("stops when it cannot read a secret, with the reason of the AWS CLI", () => {
    const { status, stderr } = render(
      SETTINGS.map((line) => line.replace("SECRET_ID_WEBHOOK=hook", "SECRET_ID_WEBHOOK=gone")),
    );
    expect(status).toBe(1);
    expect(stderr).toContain("could not read the secret gone: ResourceNotFoundException");
  });
});
