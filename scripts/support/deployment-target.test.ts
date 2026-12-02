import { describe, expect, it } from "vitest";
import { describeTarget, productionSignals, refusal } from "./deployment-target.mts";

const LOCAL = {
  CONVEX_DEPLOYMENT: "anonymous:anonymous-agent",
  CLERK_SECRET_KEY: "sk_test_abc",
};

describe("productionSignals", () => {
  it("finds nothing in a local setup", () => {
    expect(productionSignals(LOCAL)).toEqual([]);
    expect(productionSignals({})).toEqual([]);
  });

  it("finds nothing in a development deployment in the cloud", () => {
    expect(productionSignals({ ...LOCAL, CONVEX_DEPLOYMENT: "dev:happy-otter-123" })).toEqual([]);
  });

  it.each([
    "CONVEX_DEPLOY_KEY",
    "CONVEX_DEPLOYMENT_TOKEN",
    "CONVEX_SELF_HOSTED_URL",
    "CONVEX_SELF_HOSTED_ADMIN_KEY",
  ])("finds %s, which sends the Convex CLI to another deployment, and does not repeat its value", (name) => {
    const signals = productionSignals({ ...LOCAL, [name]: "prod:happy-otter-123|not-a-real-token" });
    expect(signals).toHaveLength(1);
    expect(signals[0]).toContain(`${name} is set`);
    expect(signals.join()).not.toContain("not-a-real-token");
  });

  it("does not count a variable that is set to nothing", () => {
    expect(productionSignals({ ...LOCAL, CONVEX_DEPLOY_KEY: "" })).toEqual([]);
  });

  it("finds a production deployment in .env.local", () => {
    expect(productionSignals({ ...LOCAL, CONVEX_DEPLOYMENT: "prod:happy-otter-123" })).toEqual([
      "CONVEX_DEPLOYMENT names a production deployment",
    ]);
  });

  it("finds a Clerk production key, and does not repeat it", () => {
    const signals = productionSignals({ ...LOCAL, CLERK_SECRET_KEY: "sk_live_do-not-print" });
    expect(signals).toEqual(["CLERK_SECRET_KEY is the key of a Clerk production instance"]);
  });

  it("finds every signal, not only the first", () => {
    const env = { CONVEX_DEPLOY_KEY: "x", CONVEX_DEPLOYMENT: "prod:a", CLERK_SECRET_KEY: "sk_live_b" };
    expect(productionSignals(env)).toHaveLength(3);
  });
});

describe("refusal", () => {
  it("is null for a development setup", () => {
    expect(refusal(LOCAL)).toBeNull();
  });

  it("lists each reason and says that nothing was changed", () => {
    const message = refusal({ ...LOCAL, CONVEX_DEPLOY_KEY: "x", CLERK_SECRET_KEY: "sk_live_b" });
    expect(message).toContain("  - CONVEX_DEPLOY_KEY is set");
    expect(message).toContain("  - CLERK_SECRET_KEY is the key of a Clerk production instance");
    expect(message).toContain("Nothing was changed.");
  });
});

describe("describeTarget", () => {
  it("names the deployment that the Convex CLI selects", () => {
    expect(describeTarget(LOCAL)).toBe("Convex deployment: anonymous:anonymous-agent");
  });

  it("says what to do when no deployment is selected", () => {
    expect(describeTarget({})).toContain("not set. Run `npx convex dev` first.");
  });
});
