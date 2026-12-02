import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const fromRoot = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

/**
 * Three test projects, one for each runtime:
 *
 * - `convex`: Convex functions, run by `convex-test` in the edge runtime that
 *   mirrors the Convex runtime.
 * - `shared`: pure TypeScript in `shared/`, `src/lib/`, `e2e/support/`, and `scripts/`, in Node.js.
 * - `ui`: React components, in jsdom.
 */
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@convex": fromRoot("./convex"),
      "@shared": fromRoot("./shared"),
      "@": fromRoot("./src"),
    },
  },
  test: {
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
      include: ["convex/**/*.ts", "shared/**/*.ts", "src/lib/**/*.{ts,tsx}", "src/components/**/*.{ts,tsx}"],
      exclude: [
        "convex/_generated/**",
        "convex/test.setup.ts",
        "**/*.test.{ts,tsx}",
        // Configuration that Convex evaluates at deploy time, with no logic to test.
        "convex/auth.config.ts",
        "convex/convex.config.ts",
        "convex/crons.ts",
        "convex/http.ts",
        "convex/schema.ts",
      ],
      thresholds: { statements: 100, branches: 100, functions: 100, lines: 100 },
    },
    projects: [
      {
        extends: true,
        test: {
          name: "convex",
          include: ["convex/**/*.test.ts"],
          environment: "edge-runtime",
        },
      },
      {
        extends: true,
        test: {
          name: "shared",
          include: [
            "shared/**/*.test.ts",
            "src/lib/**/*.test.ts",
            "e2e/support/**/*.test.ts",
            "scripts/**/*.test.ts",
          ],
          environment: "node",
        },
      },
      {
        extends: true,
        test: {
          name: "ui",
          include: ["src/**/*.test.tsx"],
          environment: "jsdom",
          setupFiles: ["./src/test/setup.ts"],
        },
      },
    ],
  },
});
