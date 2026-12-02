import { defineConfig } from "vitest/config";

/** A synthesis of the stack takes a few seconds. */
const TEST_TIMEOUT_MS = 60_000;

export default defineConfig({
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
    testTimeout: TEST_TIMEOUT_MS,
    hookTimeout: TEST_TIMEOUT_MS,
    coverage: {
      provider: "v8",
      reporter: ["text"],
      include: ["lib/**/*.ts"],
      thresholds: { statements: 100, branches: 100, functions: 100, lines: 100 },
    },
  },
});
