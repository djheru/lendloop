#!/usr/bin/env node
import path from "node:path";
import { App, Validations } from "aws-cdk-lib";
import { AwsSolutionsChecks } from "cdk-nag";
import { loadDeploymentConfig } from "../lib/config";
import { STACK_NAME } from "../lib/constants";
import { N8nStack } from "../lib/n8n-stack";

/**
 * The CDK app. It reads `deployment.json` from this package.
 *
 *   npx cdk synth --strict
 *   npx cdk synth --strict -c deployment=deployment.example.json
 */
const DEFAULT_SETTINGS_FILE = "deployment.json";

const app = new App();
const settingsFile: unknown = app.node.tryGetContext("deployment") ?? DEFAULT_SETTINGS_FILE;
if (typeof settingsFile !== "string") throw new Error("The context value `deployment` must be a file name.");

const config = loadDeploymentConfig(path.resolve(__dirname, "..", settingsFile));
new N8nStack(app, STACK_NAME, { config });

// cdk-nag checks the app against the AWS Solutions rules. A finding stops the
// synthesis, unless the stack acknowledges it with a reason.
Validations.of(app).addPlugins(new AwsSolutionsChecks(app));
