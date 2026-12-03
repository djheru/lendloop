#!/usr/bin/env node
// Adds the graph edges that no import statement shows.
//
// A file calls a Convex function through the generated `api` or `internal`
// object, for example `useMutation(api.loans.request)` or
// `ctx.scheduler.runAfter(0, internal.automation.dispatch.deliver, ...)`.
// The folder `convex/_generated/` is not part of the analysis, so the import
// map has no link from the caller to the module that defines the function.
// This script finds each such reference in the source and adds the edge.
//
// It adds an edge only when the target module file exists and that file
// exports the function. It never removes or changes an edge that is present.
// A second run adds nothing.
//
// A reference on a comment line names a function. It is not a call, so the
// script does not read it.
//
// Usage:
//   node .ua/add-convex-api-edges.mjs <graph.json | batch directory> [project root] [--dry-run]
//
// If the first argument is a directory, the script reads every batch-*.json
// file in it as one graph and reports only. It writes nothing.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const CONVEX_DIR = "convex";
const SOURCE_FILE_PATTERN = /\.(ts|tsx|mts|mjs)$/;
const TEST_FILE_PATTERN = /\.(test|spec)\.(ts|tsx)$/;
const BATCH_FILE_PATTERN = /^batch-\d+(?:-part-\d+)?\.json$/;
// `import { api, internal } from "@convex/_generated/api"` or a relative path to it.
const GENERATED_IMPORT_PATTERN = /import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*["'][^"']*_generated\/api["']/g;
// `api.loans.request`, `internal.automation.dispatch.deliver`. Not `foo.api.x`.
const OBJECT_REFERENCE_PATTERN = /(?<![\w$.])(api|internal)((?:\.[A-Za-z_$][\w$]*)+)/g;
// `"users:setRole"`, `"automation/dispatch:deliver"`: the form `npx convex run` takes.
const STRING_REFERENCE_PATTERN = /["'`]([a-z]\w*(?:\/[a-z]\w*)*):([A-Za-z_]\w*)["'`]/g;
const TYPEOF_PREFIX_PATTERN = /\btypeof\s+$/;
// A line of a `//` comment, or a line of a block comment: `/**`, ` * text`, ` */`.
const COMMENT_LINE_PATTERN = /^\s*(?:\/\/|\/\*|\*)/;
const JSON_INDENT = 2;
const WEIGHTS = { calls: 0.8, depends_on: 0.6 };

const args = process.argv.slice(2);
const flags = args.filter((arg) => arg.startsWith("--"));
const [graphArg, rootArg] = args.filter((arg) => !arg.startsWith("--"));
if (!graphArg) {
  console.error("usage: add-convex-api-edges.mjs <graph.json | batch directory> [project root] [--dry-run]");
  process.exit(1);
}
const projectRoot = rootArg ?? process.cwd();
const isDirectory = statSync(graphArg).isDirectory();
const dryRun = isDirectory || flags.includes("--dry-run");

const loadGraph = () => {
  if (!isDirectory) return JSON.parse(readFileSync(graphArg, "utf8"));
  const nodes = new Map();
  const edges = [];
  for (const fileName of readdirSync(graphArg).filter((name) => BATCH_FILE_PATTERN.test(name))) {
    const fragment = JSON.parse(readFileSync(join(graphArg, fileName), "utf8"));
    for (const node of fragment.nodes ?? []) nodes.set(node.id, node);
    edges.push(...(fragment.edges ?? []));
  }
  return { nodes: [...nodes.values()], edges };
};

const graph = loadGraph();
const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
const edgeKey = (source, target, type) => `${source}\u0000${target}\u0000${type}`;
const edgeKeys = new Set(graph.edges.map((edge) => edgeKey(edge.source, edge.target, edge.type)));

const sourceCache = new Map();
const readSource = (relativePath) => {
  if (!sourceCache.has(relativePath)) {
    const absolutePath = join(projectRoot, relativePath);
    sourceCache.set(relativePath, existsSync(absolutePath) ? readFileSync(absolutePath, "utf8") : null);
  }
  return sourceCache.get(relativePath);
};

const exportsFunction = (modulePath, functionName) => {
  const source = readSource(modulePath);
  return source !== null && new RegExp(`export\\s+const\\s+${functionName}\\b`).test(source);
};

// `["automation", "dispatch", "deliver"]` -> convex/automation/dispatch.ts + deliver.
// The longest module path that is a real file wins.
const resolveSegments = (segments) => {
  for (let moduleLength = segments.length - 1; moduleLength >= 1; moduleLength -= 1) {
    const modulePath = `${CONVEX_DIR}/${segments.slice(0, moduleLength).join("/")}.ts`;
    if (readSource(modulePath) === null) continue;
    const functionName = segments[moduleLength];
    return { modulePath, functionName, verified: exportsFunction(modulePath, functionName) };
  }
  return null;
};

const lineOf = (source, index) => source.slice(0, index).split("\n").length;

const isOnCommentLine = (source, index) => {
  const lineStart = source.lastIndexOf("\n", index - 1) + 1;
  return COMMENT_LINE_PATTERN.test(source.slice(lineStart, index));
};

const importedNames = (source) => {
  const names = new Set();
  for (const match of source.matchAll(GENERATED_IMPORT_PATTERN)) {
    for (const part of match[1].split(",")) {
      const name = part.trim().split(/\s+as\s+/)[0].trim();
      if (name === "api" || name === "internal") names.add(name);
    }
  }
  return names;
};

const findReferences = (filePath, source) => {
  const references = [];
  const names = importedNames(source);
  for (const match of source.matchAll(OBJECT_REFERENCE_PATTERN)) {
    if (!names.has(match[1]) || isOnCommentLine(source, match.index)) continue;
    const resolved = resolveSegments(match[2].split(".").filter(Boolean));
    if (!resolved) continue;
    const typeOnly = TYPEOF_PREFIX_PATTERN.test(source.slice(0, match.index));
    references.push({ ...resolved, typeOnly, form: match[0], line: lineOf(source, match.index) });
  }
  for (const match of source.matchAll(STRING_REFERENCE_PATTERN)) {
    if (isOnCommentLine(source, match.index)) continue;
    const resolved = resolveSegments([...match[1].split("/"), match[2]]);
    if (resolved?.verified) references.push({ ...resolved, form: match[0], line: lineOf(source, match.index) });
  }
  return references.map((reference) => ({ ...reference, filePath }));
};

// The innermost function node of the file whose line range holds the line.
const functionNodesByFile = new Map();
for (const node of graph.nodes) {
  if (node.type !== "function" || !Array.isArray(node.lineRange)) continue;
  const list = functionNodesByFile.get(node.filePath) ?? [];
  list.push(node);
  functionNodesByFile.set(node.filePath, list);
}
const enclosingNodeId = (filePath, line) => {
  const candidates = (functionNodesByFile.get(filePath) ?? [])
    .filter((node) => node.lineRange[0] <= line && line <= node.lineRange[1])
    .sort((a, b) => a.lineRange[1] - a.lineRange[0] - (b.lineRange[1] - b.lineRange[0]));
  return candidates[0]?.id ?? `file:${filePath}`;
};

const added = [];
const unverified = [];
const addEdge = (source, target, type, reason) => {
  if (source === target) return;
  if (!nodeById.has(source) || !nodeById.has(target)) return;
  const key = edgeKey(source, target, type);
  if (edgeKeys.has(key)) return;
  edgeKeys.add(key);
  const edge = { source, target, type, direction: "forward", weight: WEIGHTS[type] };
  graph.edges.push(edge);
  added.push({ ...edge, reason });
};

const sourceFiles = graph.nodes
  .filter((node) => node.type === "file" && SOURCE_FILE_PATTERN.test(node.filePath ?? ""))
  .map((node) => node.filePath)
  .sort();

for (const filePath of sourceFiles) {
  const source = readSource(filePath);
  if (source === null) continue;
  for (const reference of findReferences(filePath, source)) {
    const reason = `${filePath}:${reference.line} ${reference.form}`;
    if (!reference.verified) {
      unverified.push(reason);
      continue;
    }
    const sourceFileId = `file:${filePath}`;
    const targetFileId = `file:${reference.modulePath}`;
    const targetFunctionId = `function:${reference.modulePath}:${reference.functionName}`;

    if (TEST_FILE_PATTERN.test(filePath)) {
      // A test often calls a function of another module only to prepare data.
      // That is a dependency, not proof that the test covers the module. So a
      // test gets a file-level `depends_on` edge, and only when the graph has
      // no `tested_by` edge for the same pair already.
      if (!edgeKeys.has(edgeKey(targetFileId, sourceFileId, "tested_by"))) {
        addEdge(sourceFileId, targetFileId, "depends_on", reason);
      }
      continue;
    }
    addEdge(sourceFileId, targetFileId, "depends_on", reason);
    // `typeof api.admin.listLoans` reads the type of a function. It is not a call.
    if (!reference.typeOnly) {
      addEdge(enclosingNodeId(filePath, reference.line), targetFunctionId, "calls", reason);
    }
  }
}

const countByType = added.reduce((counts, edge) => ({ ...counts, [edge.type]: (counts[edge.type] ?? 0) + 1 }), {});
console.log(`${dryRun ? "would add" : "added"} ${added.length} edges: ${JSON.stringify(countByType)}`);
for (const edge of added) console.log(`  ${edge.type.padEnd(10)} ${edge.source} -> ${edge.target}   [${edge.reason}]`);
if (unverified.length > 0) {
  console.log(`skipped ${unverified.length} references whose function is not an export of the module:`);
  for (const reason of unverified) console.log(`  ${reason}`);
}
if (!dryRun) writeFileSync(graphArg, `${JSON.stringify(graph, null, JSON_INDENT)}\n`);
