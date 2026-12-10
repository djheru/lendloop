/**
 * Says if a pull request from Dependabot can merge with no person.
 *
 * A merge to `main` deploys the app, and the end-to-end tests are not among
 * the checks of a pull request. So an update merges by itself only if the
 * checks that do run can judge it:
 *
 * - A patch version: yes. The checks build the app and run the unit tests
 *   with it.
 * - A minor version: yes, if only the tooling uses the package (a
 *   development dependency, an action of a workflow), or if the merge
 *   deploys nothing (`infra/`).
 * - A minor version of a package that runs in production, or that builds a
 *   part of the deployed app: no. The owner runs the end-to-end tests first.
 * - A major version, a container image, and everything that this file does
 *   not know: no.
 * - A fix for a known vulnerability: no. It does not wait 7 days after its
 *   release, as each version update does.
 *
 * And the pull request must be Dependabot's alone: one commit, with a
 * signature that GitHub verified.
 *
 * The facts come from two places that only Dependabot writes: the name of
 * its branch, and the list of updates at the end of its commit message.
 *
 * `.github/workflows/dependabot-auto-merge.yml` runs this file from `main`
 * with Node.js and with no installed package, so it imports nothing from
 * `node_modules`.
 */

type SemverLevel = "major" | "minor" | "patch";
type UpdateType = `version-update:semver-${SemverLevel}`;

const MAJOR: UpdateType = "version-update:semver-major";
const MINOR: UpdateType = "version-update:semver-minor";
const PATCH: UpdateType = "version-update:semver-patch";

const DEVELOPMENT_DEPENDENCY = "direct:development";
const DEPENDABOT_LOGIN = "dependabot[bot]";

/** A branch of Dependabot has the name `dependabot/<ecosystem>/[<directory>/]<update>`. */
const BRANCH_PREFIX = "dependabot";
const NPM = "npm_and_yarn";
const GITHUB_ACTIONS = "github_actions";

/**
 * The directory of the entry for `infra/` in `.github/dependabot.yml`. A
 * merge of an update for `infra/` changes nothing on AWS: that needs
 * `npx cdk deploy`.
 */
export const INFRA_DIRECTORY = "/infra";
const INFRA_BRANCH_START = `${BRANCH_PREFIX}/${NPM}${INFRA_DIRECTORY}/`;

type Scope = "app" | "infra" | "actions";

/**
 * The groups of `.github/dependabot.yml`, in the order of that file. Each
 * group holds version updates only, and Dependabot proposes a version update
 * 7 days after its release (`cooldown`). A release that its authors take
 * back in those days does not reach this repository.
 *
 * A fix for a known vulnerability does not wait those days, and it comes
 * with no group. So an update can merge by itself only if it is in one of
 * these groups. The tests compare the names with the file.
 */
export const VERSION_UPDATE_GROUPS: Readonly<Record<Scope, readonly string[]>> = {
  app: ["next-minor", "tailwind-minor", "app-production-minor", "app-minor-and-patch"],
  infra: ["infra-minor-and-patch"],
  actions: ["actions"],
};

/**
 * Development dependencies that build a part of the deployed app. Tailwind
 * writes the CSS that the app ships, and no check looks at the result.
 */
const BUILDS_THE_APP: readonly RegExp[] = [/^tailwindcss$/, /^@tailwindcss\//];

/** One updated package, as Dependabot describes it at the end of its commit message. */
export interface UpdatedDependency {
  readonly name: string;
  /** `direct:production`, `direct:development`, or `indirect`. */
  readonly type: string;
  /** `version-update:semver-patch`, and the same with `minor` or `major`. */
  readonly updateType: string;
  /** The group of `.github/dependabot.yml`, or an empty text for an update with no group. */
  readonly group: string;
  readonly newVersion: string;
}

/** What the workflow knows about the pull request. Both texts come from GitHub, and both can be absent or broken. */
export interface PullRequestFacts {
  /** The name of the branch of the pull request. */
  readonly branch: string | undefined;
  /** The answer of `GET /repos/{owner}/{repo}/pulls/{number}/commits`. */
  readonly commitsJson: string | undefined;
}

export interface Decision {
  readonly autoMerge: boolean;
  /** Markdown for the summary of the workflow run. */
  readonly summary: readonly string[];
}

/** Reads a nested field of a value that has no known shape. */
const field = (value: unknown, ...path: readonly string[]): unknown =>
  path.reduce<unknown>(
    (current, key) =>
      typeof current === "object" && current !== null ? (current as Record<string, unknown>)[key] : undefined,
    value,
  );

/**
 * The message of Dependabot's commit, or `null` if the pull request does not
 * hold exactly one commit, from Dependabot, with a signature that GitHub
 * verified. Dependabot keeps each of its pull requests at one commit. A
 * second commit means that a person changed the branch, and the pull request
 * is then that person's to merge.
 */
export const dependabotMessage = (commitsJson: string | undefined): string | null => {
  let commits: unknown;
  try {
    commits = JSON.parse(commitsJson ?? "");
  } catch {
    return null;
  }
  if (!Array.isArray(commits) || commits.length !== 1) return null;
  const [commit] = commits;
  const message = field(commit, "commit", "message");
  const isDependabot = field(commit, "author", "login") === DEPENDABOT_LOGIN;
  const isVerified = field(commit, "commit", "verification", "verified") === true;
  return isDependabot && isVerified && typeof message === "string" ? message : null;
};

const LIST_START = "---";
const LIST_HEADER = "updated-dependencies:";
const LIST_END = "...";
/** `- key: value` starts an update, and `  key: value` continues it. */
const LIST_LINE = /^(- | {2})([a-z-]+): (.+)$/;
const TRAILER = /^Signed-off-by: /;

/**
 * The text of a value of the list. Dependabot writes a value as it is, or in
 * quotes, for example `"@clerk/nextjs"`. Every other form gives `null`.
 */
const textOf = (value: string): string | null => {
  const quote = value[0];
  const isQuoted = quote === '"' || quote === "'";
  if (isQuoted && (value.length < 2 || !value.endsWith(quote))) return null;
  const text = isQuoted ? value.slice(1, -1) : value;
  return /["'\\]/.test(text) ? null : text;
};

const toDependency = (entry: ReadonlyMap<string, string>): UpdatedDependency | null => {
  const name = entry.get("dependency-name");
  const type = entry.get("dependency-type");
  const updateType = entry.get("update-type");
  if (!name || !type || !updateType) return null;
  return {
    name,
    type,
    updateType,
    group: entry.get("dependency-group") ?? "",
    newVersion: entry.get("dependency-version") ?? "",
  };
};

/**
 * The updates that a commit message of Dependabot lists, or `null` if the
 * message does not end with exactly one list in the form that Dependabot
 * writes:
 *
 *   ---
 *   updated-dependencies:
 *   - dependency-name: "@clerk/nextjs"
 *     dependency-version: 7.10.10
 *     dependency-type: direct:production
 *     update-type: version-update:semver-patch
 *     dependency-group: app-minor-and-patch
 *   ...
 *
 * This is a reader for that one form, and not a YAML parser. It gives `null`
 * for each line that it does not know, and the pull request then waits.
 */
export const parseUpdates = (message: string): UpdatedDependency[] | null => {
  const lines = message.split(/\r?\n/);
  // The first start line opens the list and the first end line closes it. Each line between them must
  // be a line of the list, and only a trailer can follow. So a second list gives `null` too.
  const start = lines.indexOf(LIST_START);
  const end = lines.indexOf(LIST_END);
  if (start === -1 || end < start) return null;
  if (lines[start + 1] !== LIST_HEADER) return null;
  if (lines.slice(end + 1).some((line) => line !== "" && !TRAILER.test(line))) return null;

  const entries: Map<string, string>[] = [];
  for (const line of lines.slice(start + 2, end)) {
    const match = LIST_LINE.exec(line);
    if (match === null) return null;
    const [, lead, key, value] = match;
    const text = textOf(value);
    if (lead === "- ") entries.push(new Map());
    const entry = entries.at(-1);
    if (text === null || entry === undefined || entry.has(key)) return null;
    entry.set(key, text);
  }

  const updates = entries.map(toDependency);
  const isComplete = (list: (UpdatedDependency | null)[]): list is UpdatedDependency[] =>
    !list.includes(null);
  return updates.length > 0 && isComplete(updates) ? updates : null;
};

/** The second part of the name of a Dependabot branch, or `null` for every other branch. */
const ecosystemOf = (branch: string): string | null => {
  const [prefix, ecosystem] = branch.split("/");
  return prefix === BRANCH_PREFIX && ecosystem ? ecosystem : null;
};

/** The part of the repository that the branch updates, or `null` if no check judges that part. */
const scopeOf = (branch: string): Scope | null => {
  const ecosystem = ecosystemOf(branch);
  if (ecosystem === GITHUB_ACTIONS) return "actions";
  if (ecosystem !== NPM) return null;
  return branch.startsWith(INFRA_BRANCH_START) ? "infra" : "app";
};

const buildsTheApp = (name: string): boolean => BUILDS_THE_APP.some((pattern) => pattern.test(name));

/** Why the update waits for the owner, or `null` if it can merge by itself. */
export const reasonToWait = (dependency: UpdatedDependency, branch: string): string | null => {
  const scope = scopeOf(branch);
  if (scope === null) return "no check of a pull request judges an update of this kind";
  if (dependency.updateType === MAJOR) return "it is a major version";
  // The branch and the group must agree. An update with no group gets no rule of a group.
  if (!VERSION_UPDATE_GROUPS[scope].includes(dependency.group)) {
    return "it is not in a group of version updates, and only those wait 7 days after a release";
  }
  if (dependency.updateType === PATCH) return null;
  if (dependency.updateType !== MINOR) return "the size of the update is not known";
  if (scope !== "app") return null;
  if (dependency.type !== DEVELOPMENT_DEPENDENCY) {
    return "it is a minor version of a package that is not a development dependency";
  }
  if (buildsTheApp(dependency.name)) {
    return "it is a minor version of a package that builds a part of the deployed app";
  }
  return null;
};

const WAITS = "### This pull request waits for the owner";
const MERGES = "### This pull request merges by itself when the checks pass";

/** Keeps a value from the commit message inside one cell of a Markdown table. */
const cell = (text: string): string => text.replace(/[|`]/g, " ");

const row = (dependency: UpdatedDependency, reason: string | null): string =>
  `| \`${cell(dependency.name)}\` | ${cell(dependency.newVersion)} | ${
    reason === null ? "Can merge" : `Waits: ${reason}`
  } |`;

/** The decision for one pull request. It is "wait" for everything that is absent, broken, or not known. */
export const decide = ({ branch, commitsJson }: PullRequestFacts): Decision => {
  const message = dependabotMessage(commitsJson);
  if (message === null) {
    return {
      autoMerge: false,
      summary: [WAITS, "", "It does not hold exactly one commit from Dependabot with a verified signature."],
    };
  }
  const updates = parseUpdates(message);
  if (updates === null) {
    return {
      autoMerge: false,
      summary: [
        WAITS,
        "",
        "The commit message does not end with one list of updates in the form of Dependabot.",
      ],
    };
  }
  const verdicts = updates.map((dependency) => ({
    dependency,
    reason: reasonToWait(dependency, branch ?? ""),
  }));
  const autoMerge = verdicts.every(({ reason }) => reason === null);
  return {
    autoMerge,
    summary: [
      autoMerge ? MERGES : WAITS,
      "",
      "| Package | New version | Decision |",
      "| --- | --- | --- |",
      ...verdicts.map(({ dependency, reason }) => row(dependency, reason)),
    ],
  };
};
