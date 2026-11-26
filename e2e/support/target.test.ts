import { describe, expect, it } from "vitest";
import { assertCliTarget, assertSafeTarget, remotePartsOf, targetFromEnv } from "./target";
import type { TestTarget } from "./target";

/** Vitest runs this file. Playwright runs only the `*.spec.ts` files. */

/** The message of the error that a check throws, or an empty string if it accepts. */
const refusalOf = (check: () => void): string => {
  try {
    check();
    return "";
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
};

const LOCAL: TestTarget = {
  appUrl: "http://localhost:3000",
  convexUrl: "http://127.0.0.1:3210",
  cliOverrides: [],
  clerkSecretKey: "sk_test_abc",
  allowRemote: false,
};

describe("targetFromEnv", () => {
  it("uses the addresses of local development when nothing is set", () => {
    expect(targetFromEnv({ CLERK_SECRET_KEY: "sk_test_abc" })).toEqual(LOCAL);
  });

  it("reads the addresses, the key, and the override", () => {
    const target = targetFromEnv({
      E2E_APP_URL: "https://staging.example.com",
      NEXT_PUBLIC_CONVEX_URL: "https://happy-otter-123.convex.cloud",
      CLERK_SECRET_KEY: "sk_test_abc",
      E2E_ALLOW_REMOTE: "true",
    });
    expect(target).toEqual({
      appUrl: "https://staging.example.com",
      convexUrl: "https://happy-otter-123.convex.cloud",
      cliOverrides: [],
      clerkSecretKey: "sk_test_abc",
      allowRemote: true,
    });
  });

  it.each(["1", "yes", "TRUE", ""])("does not read E2E_ALLOW_REMOTE=%j as the override", (value) => {
    expect(targetFromEnv({ E2E_ALLOW_REMOTE: value }).allowRemote).toBe(false);
  });

  it.each([
    "CONVEX_DEPLOY_KEY",
    "CONVEX_DEPLOYMENT_TOKEN",
    "CONVEX_SELF_HOSTED_URL",
    "CONVEX_SELF_HOSTED_ADMIN_KEY",
  ])("names %s, which sends the Convex CLI to another deployment, and drops its value", (name) => {
    const target = targetFromEnv({ CLERK_SECRET_KEY: "sk_test_abc", [name]: "not-a-real-key" });
    expect(target.cliOverrides).toEqual([name]);
    expect(JSON.stringify(target)).not.toContain("not-a-real-key");
  });

  it("does not name a variable that is set to nothing", () => {
    expect(targetFromEnv({ CONVEX_DEPLOY_KEY: "" }).cliOverrides).toEqual([]);
  });
});

describe("assertSafeTarget", () => {
  it("accepts a target that is all on this machine", () => {
    expect(refusalOf(() => assertSafeTarget(LOCAL))).toBe("");
  });

  it.each(["http://localhost:3000", "http://127.0.0.1:3000", "http://[::1]:3000"])(
    "reads %s as this machine",
    (appUrl) => {
      expect(remotePartsOf({ ...LOCAL, appUrl })).toEqual([]);
    },
  );

  it("refuses an app that is not on this machine", () => {
    expect(refusalOf(() => assertSafeTarget({ ...LOCAL, appUrl: "https://www.lendloop.app" }))).toContain(
      "Refusing to run against the app at www.lendloop.app.",
    );
  });

  it("refuses a local app that uses a Convex deployment in the cloud", () => {
    const target = { ...LOCAL, convexUrl: "https://happy-otter-123.convex.cloud" };
    expect(refusalOf(() => assertSafeTarget(target))).toContain(
      "Refusing to run against the Convex deployment at happy-otter-123.convex.cloud.",
    );
  });

  it("refuses a variable that sends the Convex CLI to another deployment, and names it", () => {
    const target = { ...LOCAL, cliOverrides: ["CONVEX_DEPLOYMENT_TOKEN"] };
    expect(refusalOf(() => assertSafeTarget(target))).toContain(
      "Refusing to run against the Convex deployment of CONVEX_DEPLOYMENT_TOKEN.",
    );
  });

  it("names every remote part", () => {
    const remote = { ...LOCAL, appUrl: "https://www.lendloop.app", convexUrl: "https://x.convex.cloud" };
    expect(refusalOf(() => assertSafeTarget(remote))).toContain(
      "the app at www.lendloop.app and the Convex deployment at x.convex.cloud",
    );
  });

  it("reads an address that is not a URL as remote", () => {
    expect(remotePartsOf({ ...LOCAL, appUrl: "not a url" })).toEqual(["the app at not a url"]);
  });

  it("accepts a remote target when the person who runs the tests allows it", () => {
    const remote = { ...LOCAL, convexUrl: "https://x.convex.cloud", allowRemote: true };
    expect(refusalOf(() => assertSafeTarget(remote))).toBe("");
  });

  it.each(["sk_live_abc", "pk_test_abc"])(
    "refuses the Clerk key %j, and the override does not change that",
    (clerkSecretKey) => {
      const target = { ...LOCAL, clerkSecretKey, allowRemote: true };
      expect(refusalOf(() => assertSafeTarget(target))).toContain(
        "is not the key of a Clerk development instance",
      );
    },
  );

  it.each([undefined, ""])("says that the Clerk key is not set for %j", (clerkSecretKey) => {
    expect(refusalOf(() => assertSafeTarget({ ...LOCAL, clerkSecretKey }))).toContain(
      "CLERK_SECRET_KEY is not set.",
    );
  });

  it("does not print the Clerk key", () => {
    const refusal = refusalOf(() => assertSafeTarget({ ...LOCAL, clerkSecretKey: "sk_live_do-not-print" }));
    expect(refusal).toContain("CLERK_SECRET_KEY");
    expect(refusal).not.toContain("do-not-print");
  });
});

describe("assertCliTarget", () => {
  const LOCAL_CLI = {
    convexUrl: "http://127.0.0.1:3210",
    cliUrl: "http://127.0.0.1:3210",
    allowRemote: false,
  };
  const CLOUD = "https://happy-otter-123.convex.cloud";
  const OTHER_CLOUD = "https://calm-lion-456.convex.cloud";

  it("accepts a write when the app and the CLI both use this machine", () => {
    expect(refusalOf(() => assertCliTarget(LOCAL_CLI))).toBe("");
    expect(refusalOf(() => assertCliTarget({ ...LOCAL_CLI, convexUrl: "http://localhost:3210" }))).toBe("");
  });

  it("refuses a write when the CLI selects a deployment in the cloud and the app is local", () => {
    const refusal = refusalOf(() => assertCliTarget({ ...LOCAL_CLI, cliUrl: CLOUD }));
    expect(refusal).toContain("The Convex CLI selects the deployment at happy-otter-123.convex.cloud");
    expect(refusal).toContain("the app under test uses the one at 127.0.0.1");
  });

  it("refuses that write with the override too, because the two are different deployments", () => {
    const refusal = refusalOf(() => assertCliTarget({ ...LOCAL_CLI, cliUrl: CLOUD, allowRemote: true }));
    expect(refusal).toContain("Both must be the same deployment.");
  });

  it("refuses two different deployments in the cloud, with the override or without it", () => {
    for (const allowRemote of [true, false]) {
      const refusal = refusalOf(() =>
        assertCliTarget({ convexUrl: CLOUD, cliUrl: OTHER_CLOUD, allowRemote }),
      );
      expect(refusal).toContain("Both must be the same deployment.");
    }
  });

  it("refuses one deployment in the cloud without the override", () => {
    const refusal = refusalOf(() => assertCliTarget({ convexUrl: CLOUD, cliUrl: CLOUD, allowRemote: false }));
    expect(refusal).toContain("on the Convex deployment at happy-otter-123.convex.cloud");
    expect(refusal).toContain("E2E_ALLOW_REMOTE=true");
  });

  it("accepts one deployment in the cloud with the override", () => {
    expect(refusalOf(() => assertCliTarget({ convexUrl: CLOUD, cliUrl: CLOUD, allowRemote: true }))).toBe("");
  });

  it("refuses an answer from the CLI that is not an address", () => {
    const refusal = refusalOf(() => assertCliTarget({ ...LOCAL_CLI, cliUrl: "", allowRemote: true }));
    expect(refusal).toContain("Both must be the same deployment.");
  });
});
