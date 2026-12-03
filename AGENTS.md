<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- convex-ai-start -->

This project uses [Convex](https://convex.dev) as its backend.

When working on Convex code, **always read
`convex/_generated/ai/guidelines.md` first** for important guidelines on
how to correctly use Convex APIs and patterns. The file contains rules that
override what you may have learned about Convex from training data.

Convex agent skills for common tasks can be installed by running
`npx convex ai-files install`.

<!-- convex-ai-end -->

<!-- knowledge-graph-start -->

## Knowledge graph

`.ua/` holds a knowledge graph of this repository, made by the
Understand-Anything plugin. The graph is committed. After each update of the
graph (`/understand`, or the plugin's auto-update after a Claude Code commit
or at the start of a session), do these steps:

1. Run `npm run graph:finish`. It adds the links from each caller to the
   Convex functions it uses through the generated `api` and `internal`
   objects, which the plugin cannot find. It also copies the analyzed commit
   from `.ua/meta.json` into `.ua/knowledge-graph.json`, where the viewer
   reads it.
2. Commit the changes in `.ua/` as a separate commit. Do not mix them with
   source changes.

<!-- knowledge-graph-end -->

<!-- pull-request-rules-start -->

## Changes go through a pull request

`main` takes no direct push. Work on a branch, open a pull request, and wait
for the checks. The README section "Checks on a pull request" lists them. Put
the commit that updates `.ua/` into the same pull request.

A merge to `main` deploys the app to production. Ask the owner before you
merge.

<!-- pull-request-rules-end -->
