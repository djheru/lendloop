import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Vitest runs this file. It replaces the one function that starts a program,
 * so no test here starts the Convex CLI.
 */
const execFileSync = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", () => ({ execFileSync }));

const LOCAL = "http://127.0.0.1:3210";
const CLOUD = "https://happy-otter-123.convex.cloud";

/** The CLI commands that ran, as the word after `convex`. */
const commands = (): string[] => execFileSync.mock.calls.map(([, args]) => (args as string[])[1]);

/** Makes the fake CLI report one deployment, in the shape of `npx convex function-spec`. */
const cliSelects = (answer: unknown): void => {
  execFileSync.mockImplementation((_program: string, args: string[]) =>
    args[1] === "function-spec" ? JSON.stringify(answer) : "",
  );
};

/** A new copy of the module for each test, because it remembers that it checked. */
const loadOperator = () => import("./operator");

beforeEach(() => {
  vi.resetModules();
  execFileSync.mockReset();
  vi.stubEnv("NEXT_PUBLIC_CONVEX_URL", LOCAL);
  vi.stubEnv("E2E_ALLOW_REMOTE", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("runInternal", () => {
  it("asks the CLI for its deployment first, and then runs the function", async () => {
    cliSelects({ url: LOCAL, functions: [] });
    const { runInternal } = await loadOperator();

    runInternal("users:setRole", { email: "a@example.com", role: "admin" });

    expect(commands()).toEqual(["function-spec", "run"]);
    expect(execFileSync.mock.calls[1][1]).toEqual([
      "convex",
      "run",
      "users:setRole",
      '{"email":"a@example.com","role":"admin"}',
    ]);
  });

  it("writes nothing when the CLI selects a deployment that the app does not use", async () => {
    cliSelects({ url: CLOUD, functions: [] });
    const { runInternal } = await loadOperator();

    expect(() => runInternal("users:setRole", { email: "a@example.com", role: "user" })).toThrow(
      "The Convex CLI selects the deployment at happy-otter-123.convex.cloud",
    );
    expect(commands()).toEqual(["function-spec"]);
  });

  it("checks again after a refusal, and still writes nothing", async () => {
    cliSelects({ url: CLOUD, functions: [] });
    const { runInternal } = await loadOperator();

    expect(() => runInternal("users:setRole", { email: "a@example.com", role: "user" })).toThrow();
    expect(() => runInternal("users:setRole", { email: "a@example.com", role: "user" })).toThrow();
    expect(commands()).toEqual(["function-spec", "function-spec"]);
  });

  it("writes nothing when the answer of the CLI names no deployment", async () => {
    cliSelects({ functions: [] });
    const { runInternal } = await loadOperator();

    expect(() => runInternal("users:setRole", { email: "a@example.com", role: "user" })).toThrow(
      "did not say which deployment it selects",
    );
    expect(commands()).toEqual(["function-spec"]);
  });

  it("asks one time for several writes", async () => {
    cliSelects({ url: LOCAL, functions: [] });
    const { runInternal } = await loadOperator();

    runInternal("users:resetRateLimits", { email: "a@example.com" });
    runInternal("users:setRole", { email: "a@example.com", role: "admin" });

    expect(commands()).toEqual(["function-spec", "run", "run"]);
  });

  it("writes to a deployment in the cloud only with the override, and only if the app uses it too", async () => {
    vi.stubEnv("NEXT_PUBLIC_CONVEX_URL", CLOUD);
    cliSelects({ url: CLOUD, functions: [] });
    const { runInternal } = await loadOperator();
    expect(() => runInternal("users:setRole", { email: "a@example.com", role: "admin" })).toThrow(
      "E2E_ALLOW_REMOTE=true",
    );

    vi.stubEnv("E2E_ALLOW_REMOTE", "true");
    runInternal("users:setRole", { email: "a@example.com", role: "admin" });
    expect(commands()).toEqual(["function-spec", "function-spec", "run"]);
  });
});
