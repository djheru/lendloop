import { App } from "aws-cdk-lib";
import { Template } from "aws-cdk-lib/assertions";
import cdkJson from "../cdk.json";
import example from "../deployment.example.json";
import { parseDeploymentConfig } from "../lib/config";
import type { DeploymentConfig } from "../lib/config";
import { N8nStack } from "../lib/n8n-stack";

/** The settings of `deployment.example.json`, with changes for one test. */
export const settings = (changes: Record<string, unknown> = {}): DeploymentConfig =>
  parseDeploymentConfig({ ...example, ...changes });

export interface Built {
  app: App;
  stack: N8nStack;
  template: Template;
  /** The template as plain JSON, for checks that the assertions library has no matcher for. */
  json: TemplateJson;
}

export interface TemplateResource {
  Type: string;
  Properties: Record<string, unknown>;
  Metadata?: Record<string, unknown>;
  CreationPolicy?: unknown;
}

export interface TemplateJson {
  Resources: Record<string, TemplateResource>;
  Outputs: Record<string, { Value: unknown; Description?: string }>;
}

export const buildApp = (changes: Record<string, unknown> = {}): { app: App; stack: N8nStack } => {
  // The feature flags of cdk.json, so a test sees the template that `cdk synth` makes.
  const app = new App({ context: cdkJson.context });
  const stack = new N8nStack(app, "LendloopN8n", { config: settings(changes) });
  return { app, stack };
};

export const build = (changes: Record<string, unknown> = {}): Built => {
  const { app, stack } = buildApp(changes);
  const template = Template.fromStack(stack);
  return { app, stack, template, json: template.toJSON() as TemplateJson };
};

export const resourcesOfType = (json: TemplateJson, type: string): TemplateResource[] =>
  Object.values(json.Resources).filter((resource) => resource.Type === type);

export const HOST_LOGICAL_ID = "N8nHost";

export interface InitFile {
  content: unknown;
  mode: string;
}

export interface InitConfig {
  files?: Record<string, InitFile>;
  sources?: Record<string, unknown>;
  commands?: Record<string, { command: unknown }>;
  packages?: Record<string, Record<string, unknown>>;
  services?: {
    systemd: Record<
      string,
      { enabled: boolean; ensureRunning: boolean; files?: string[]; sources?: string[] }
    >;
  };
}

export type InitMetadata = Record<string, InitConfig> & { configSets: Record<string, string[]> };

export const initOf = (json: TemplateJson): InitMetadata =>
  json.Resources[HOST_LOGICAL_ID]?.Metadata?.["AWS::CloudFormation::Init"] as InitMetadata;

/** The text of a cfn-init file. A file with CloudFormation references is joined, with `<ref>` for each one. */
export const fileText = (file: InitFile | undefined): string => {
  const content = file?.content;
  if (typeof content === "string") return content;
  const parts = (content as { "Fn::Join": [string, unknown[]] })["Fn::Join"][1];
  return parts.map((part) => (typeof part === "string" ? part : "<ref>")).join("");
};
