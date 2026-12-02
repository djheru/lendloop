import convexPlugin from "@convex-dev/eslint-plugin";
import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const RAW_BUILDER_MESSAGE =
  "Use a builder from convex/functions.ts (publicQuery, identityMutation, userQuery, userMutation, " +
  "adminQuery, adminMutation). " +
  "The builder name states who can call the function and runs the access check.";

const rawBuilderRestriction = (name) => ({
  name,
  importNames: ["query", "mutation", "action"],
  message: RAW_BUILDER_MESSAGE,
});

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "coverage/**",
    "playwright-report/**",
    "test-results/**",
    "next-env.d.ts",
    "convex/_generated/**",
    ".ua/**",
    "infra/cdk.out/**",
    "infra/node_modules/**",
  ]),
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/consistent-type-imports": ["error", { fixStyle: "separate-type-imports" }],
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", ignoreRestSiblings: true },
      ],
      "func-style": ["error", "expression"],
      "prefer-arrow-callback": "error",
      "no-console": ["error", { allow: ["info", "warn", "error"] }],
      eqeqeq: ["error", "always"],
    },
  },
  {
    files: ["convex/**/*.ts"],
    plugins: { "@convex-dev": convexPlugin },
    rules: {
      "@convex-dev/no-old-registered-function-syntax": "error",
      "@convex-dev/require-args-validator": "error",
      "@convex-dev/require-access-control": "error",
      "@convex-dev/explicit-table-ids": "error",
      "@convex-dev/no-filter-in-query": "error",
      "@convex-dev/no-collect-in-query": "error",
      "@convex-dev/no-top-of-hour-crons": "error",
      "@convex-dev/no-schema-import-cycle": "error",
      "@convex-dev/no-duplicate-indexes": "error",
      "@convex-dev/no-process-env": "error",
    },
  },
  {
    // Access control by construction: only convex/functions.ts can touch the raw
    // public builders. Every other file must pick a builder that names its caller.
    files: ["convex/**/*.ts"],
    ignores: ["convex/functions.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            rawBuilderRestriction("./_generated/server"),
            rawBuilderRestriction("../_generated/server"),
            rawBuilderRestriction("../../_generated/server"),
            // The same three builders under the names that the Convex package gives them.
            {
              name: "convex/server",
              importNames: ["queryGeneric", "mutationGeneric", "actionGeneric"],
              message: RAW_BUILDER_MESSAGE,
            },
          ],
        },
      ],
    },
  },
  {
    // Command-line scripts print their progress to standard output.
    files: ["scripts/**", "n8n/init/**"],
    rules: { "no-console": "off" },
  },
  {
    // Convex reads this one variable while it loads the auth config, before
    // the typed `env` object exists.
    files: ["convex/auth.config.ts"],
    rules: { "@convex-dev/no-process-env": "off" },
  },
]);

export default eslintConfig;
