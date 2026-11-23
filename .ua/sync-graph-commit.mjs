#!/usr/bin/env node
// Copies the analyzed commit from meta.json into knowledge-graph.json.
//
// The plugin's auto-update can change meta.json only. It does that when a
// commit changes no function, class, import, or export. The viewer reads the
// commit from the graph file, field `project.gitCommitHash`, and shows a
// warning when that commit is behind the code. This script makes the two
// files agree. It changes nothing else, and a second run changes nothing.
//
// Usage:
//   node .ua/sync-graph-commit.mjs [data directory]
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const JSON_INDENT = 2;

const dataDirectory = process.argv[2] ?? dirname(fileURLToPath(import.meta.url));
const graphPath = join(dataDirectory, "knowledge-graph.json");
const metaPath = join(dataDirectory, "meta.json");

const fail = (message) => {
  console.error(message);
  process.exit(1);
};

const meta = JSON.parse(readFileSync(metaPath, "utf8"));
const graph = JSON.parse(readFileSync(graphPath, "utf8"));

if (typeof meta.gitCommitHash !== "string" || meta.gitCommitHash === "") {
  fail(`${metaPath} has no gitCommitHash`);
}
if (typeof graph.project !== "object" || graph.project === null) {
  fail(`${graphPath} has no project object`);
}

if (graph.project.gitCommitHash === meta.gitCommitHash) {
  console.log(`graph commit is current: ${meta.gitCommitHash}`);
} else {
  const previous = graph.project.gitCommitHash;
  graph.project.gitCommitHash = meta.gitCommitHash;
  if (typeof meta.lastAnalyzedAt === "string") graph.project.analyzedAt = meta.lastAnalyzedAt;
  writeFileSync(graphPath, `${JSON.stringify(graph, null, JSON_INDENT)}\n`);
  console.log(`graph commit: ${previous} -> ${meta.gitCommitHash}`);
}
