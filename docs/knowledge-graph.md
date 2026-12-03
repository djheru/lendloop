# The knowledge graph and its viewer

The folder [`.ua/`](../.ua) holds a knowledge graph of this repository. The
[Understand-Anything](https://github.com/Egonex-AI/Understand-Anything) plugin
for Claude Code made it from the code, the documents, and the n8n workflows.
Each file and each function is a node with a summary. Each link is a
relation, for example an import, a call, a test, or a document that describes
the file.

![The graph viewer with the file dispatch.ts selected. The panel on the right shows the summary, the tags, and the functions of the file.](images/knowledge-graph.png)

The graph also holds two kinds of link that no `import` statement shows:

- A screen calls a Convex function through the generated `api` object, for
  example `useMutation(api.loans.request)`.
- Convex and n8n call each other over signed HTTP.

## Open the viewer

The viewer runs on your machine and reads `.ua/knowledge-graph.json`. It calls
no language model and needs no API key.

1. Install the plugin in Claude Code. See the plugin's
   [quick start](https://github.com/Egonex-AI/Understand-Anything#-quick-start).
2. Open Claude Code in the repository root and run `/understand-dashboard`.
3. The terminal prints an address of this form:
   `http://127.0.0.1:5173/?token=...`. Open the full address. Without the
   token, the page shows no data.

The plugin's releases also have a viewer that runs without Claude Code. This
repository was not tested with it.

## Find your way

| To do this                            | Do this                                                                                                                                         |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Learn the system in order             | Select **Start Tour** in the right panel. Each step explains one part and names its files. Most steps also name the test that proves the claim. |
| Follow one loan event to n8n and back | Read the tour steps about the outbox, the dispatcher, the n8n workflow, and the callback routes.                                                |
| See what a layer holds                | Select a layer card, for example **Convex Automation Bridge**. Press `Esc` to go back.                                                          |
| Read about one file                   | Select its node. The right panel shows the summary, the functions in the file, and each connection. **Open code** shows the source.             |
| Find a file or a topic                | Type in the search box. It matches names, summaries, and tags.                                                                                  |
| Find how two files connect            | Select **Path** in the top bar. It finds a path between two nodes.                                                                              |
| Show fewer nodes                      | Use the type buttons, for example **Code** and **Docs**, or select **Filter**.                                                                  |
| Change the view                       | **Learn** shows the layers. **Overview** shows the whole graph. **Deep Dive** shows statistics by node type and by complexity.                  |
| See the keyboard shortcuts            | Press `?`.                                                                                                                                      |

## Keep the graph current

The graph describes one commit, and `.ua/meta.json` records which one. If
files changed after that commit, the viewer shows a warning at the top.

An update needs a language model. It runs on a developer machine, in Claude
Code with the plugin, and not in CI.

The plugin's auto-update is on in [`.ua/config.json`](../.ua/config.json). The
update starts by itself at two moments:

- after a commit that Claude Code makes
- at the start of a Claude Code session, if the graph is behind the last
  commit

A commit from a terminal starts nothing. The update then runs at the start of
the next session. To update at once, run `/understand`.

The plugin first compares each changed file with a stored fingerprint. A
commit that adds or removes no function, class, import, or export costs no
model call. For other commits, the plugin analyzes only the changed files.

After each update, do these steps. Claude Code does them by itself, because
[`CLAUDE.md`](../CLAUDE.md) tells it to.

1. Run `npm run graph:finish`. It adds the links from each caller, a screen
   or another Convex file, to the Convex functions that it uses through the
   generated `api` and `internal` objects. The plugin cannot find those links,
   because `convex/_generated/` is not part of the analysis. It also records
   the analyzed commit in the graph file, where the viewer reads it.
2. Commit the changes in `.ua/` as a separate commit.

`main` takes a change only through a pull request, so that commit goes into
the pull request of the change. The pull request merges with a merge commit.
A squash or a rebase gives each commit a new ID, and then `.ua/meta.json`
names a commit that is not in the history. The repository allows neither.

Three things to know:

- A language model wrote the summaries. If a summary and the code disagree,
  the code is correct.
- [`.ua/.understandignore`](../.ua/.understandignore) lists what the analysis
  leaves out: generated Convex code, the two lockfiles, the screenshots, the
  installed packages and the build output of `infra/`, and every secret file
  and folder of local state.
- The first full analysis used about 2.6 million model tokens. An update costs
  less, because it analyzes only the changed files.
