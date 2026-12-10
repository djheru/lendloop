import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decide, dependabotMessage, INFRA, parseUpdates, reasonToWait } from "./auto-merge-policy.mts";
import type { UpdatedDependency } from "./auto-merge-policy.mts";

const PATCH = "version-update:semver-patch";
const MINOR = "version-update:semver-minor";
const MAJOR = "version-update:semver-major";

/** Branch names in the forms that Dependabot gave to pull requests 3 and 7 of this repository. */
const APP_BRANCH = "dependabot/npm_and_yarn/app-minor-and-patch-e984020dd1";
const INFRA_BRANCH = "dependabot/npm_and_yarn/infra/infra-minor-and-patch-0a1b2c3d4e";
const ACTIONS_BRANCH = "dependabot/github_actions/actions-0a1b2c3d4e";

const DEPENDABOT = "dependabot[bot]";
const TRAILER = "Signed-off-by: dependabot[bot] <support@github.com>";

/** A patch version of a development dependency of the app. Each test changes what it is about. */
const update = (overrides: Partial<UpdatedDependency> = {}): UpdatedDependency => ({
  name: "vitest",
  type: "direct:development",
  updateType: PATCH,
  group: "app-minor-and-patch",
  newVersion: "5.1.2",
  ...overrides,
});

const inInfra = (overrides: Partial<UpdatedDependency> = {}): UpdatedDependency =>
  update({ group: INFRA.group, ...overrides });

/** The lines of one update, as Dependabot writes them. It puts a name that starts with `@` in quotes. */
const listEntry = ({ name, type, updateType, group, newVersion }: UpdatedDependency): string[] => [
  `- dependency-name: ${name.startsWith("@") ? `"${name}"` : name}`,
  `  dependency-version: ${newVersion}`,
  `  dependency-type: ${type}`,
  `  update-type: ${updateType}`,
  ...(group ? [`  dependency-group: ${group}`] : []),
];

/** A commit message with the parts that Dependabot wrote for pull request 3: a table, links, the list, a trailer. */
const messageWith = (listLines: readonly string[]): string =>
  [
    "chore(deps): Bump the app-minor-and-patch group with 2 updates",
    "",
    "Bumps the app-minor-and-patch group with 2 updates:",
    "",
    "| Package | From | To |",
    "| --- | --- | --- |",
    "| [vitest](https://github.com/vitest-dev/vitest/tree/HEAD/packages/vitest) | `5.1.1` | `5.1.2` |",
    "",
    "Updates `vitest` from 5.1.1 to 5.1.2",
    "- [Release notes](https://github.com/vitest-dev/vitest/releases)",
    "",
    "---",
    "updated-dependencies:",
    ...listLines,
    "...",
    "",
    TRAILER,
    "",
  ].join("\n");

const messageOf = (updates: readonly UpdatedDependency[]): string => messageWith(updates.flatMap(listEntry));

/** One entry of the answer of GitHub's "list commits on a pull request", cut to the fields that count. */
const commit = (
  login: string | null,
  verified: boolean,
  message: unknown = messageOf([update()]),
): unknown => ({
  author: login === null ? null : { login },
  commit: { message, verification: { verified } },
});

const commitsOf = (updates: readonly UpdatedDependency[]): string =>
  JSON.stringify([commit(DEPENDABOT, true, messageOf(updates))]);

describe("reasonToWait, for the app", () => {
  it.each(["direct:production", "direct:development", "indirect"])(
    "lets a patch version of a %s package merge",
    (type) => {
      expect(reasonToWait(update({ type }), APP_BRANCH)).toBeNull();
    },
  );

  it("lets a minor version of a development dependency merge", () => {
    expect(reasonToWait(update({ name: "@clerk/backend", updateType: MINOR }), APP_BRANCH)).toBeNull();
  });

  it.each(["direct:production", "indirect", "something new"])(
    "holds a minor version of a package of the type '%s'",
    (type) => {
      expect(reasonToWait(update({ name: "convex", type, updateType: MINOR }), APP_BRANCH)).toBe(
        "it is a minor version of a package that is not a development dependency",
      );
    },
  );

  it.each(["tailwindcss", "@tailwindcss/turbopack", "@tailwindcss/postcss"])(
    "holds a minor version of %s, which writes the CSS of the deployed app",
    (name) => {
      expect(reasonToWait(update({ name, updateType: MINOR }), APP_BRANCH)).toBe(
        "it is a minor version of a package that builds a part of the deployed app",
      );
    },
  );

  it("lets a patch version of Tailwind merge", () => {
    expect(reasonToWait(update({ name: "tailwindcss" }), APP_BRANCH)).toBeNull();
  });

  it("does not take a package for Tailwind because its name holds the word", () => {
    expect(
      reasonToWait(update({ name: "prettier-plugin-tailwindcss", updateType: MINOR }), APP_BRANCH),
    ).toBeNull();
  });

  it("holds a major version, also of a development dependency", () => {
    expect(reasonToWait(update({ name: "typescript", updateType: MAJOR }), APP_BRANCH)).toBe(
      "it is a major version",
    );
  });

  it.each(["version-update:semver-epoch", "patch", "version-update:semver-patch "])(
    "holds an update of the unknown size '%s'",
    (updateType) => {
      expect(reasonToWait(update({ updateType }), APP_BRANCH)).toBe("the size of the update is not known");
    },
  );
});

describe("reasonToWait, for infra/", () => {
  const minorOfProduction = { name: "aws-cdk-lib", type: "direct:production", updateType: MINOR };
  const appRule = "it is a minor version of a package that is not a development dependency";

  it("lets a minor version of a production dependency merge, because the merge deploys nothing", () => {
    expect(reasonToWait(inInfra(minorOfProduction), INFRA_BRANCH)).toBeNull();
  });

  it("holds a major version", () => {
    expect(reasonToWait(inInfra({ updateType: MAJOR }), INFRA_BRANCH)).toBe("it is a major version");
  });

  it("gives the rule of the app to an update with the group of infra/ on a branch of the app", () => {
    expect(reasonToWait(inInfra(minorOfProduction), APP_BRANCH)).toBe(appRule);
  });

  it("gives the rule of the app to an update with no group, such as a security fix for infra/", () => {
    const branch = "dependabot/npm_and_yarn/infra/aws-cdk-lib-2.279.0";
    expect(reasonToWait(update({ ...minorOfProduction, group: "" }), branch)).toBe(appRule);
  });

  it("does not take a package of the app for infra/ because its name starts with the word", () => {
    const branch = "dependabot/npm_and_yarn/infrastructure-kit-1.3.0";
    expect(reasonToWait(inInfra({ ...minorOfProduction, name: "infrastructure-kit" }), branch)).toBe(appRule);
  });

  it("names the group that .github/dependabot.yml gives to infra/, and to no other entry", () => {
    const entries = readFileSync(".github/dependabot.yml", "utf8").split("\n  - package-ecosystem: ");
    const infra = entries.filter((entry) => entry.includes(`\n    directory: ${INFRA.directory}\n`));
    expect(infra).toHaveLength(1);
    expect(infra[0]).toMatch(/^npm\n/);
    expect(infra[0]).toContain(`\n      ${INFRA.group}:\n`);
    expect(entries.filter((entry) => entry.includes(`\n      ${INFRA.group}:\n`))).toHaveLength(1);
  });
});

describe("reasonToWait, for the actions of the workflows", () => {
  const action = (updateType: string): UpdatedDependency =>
    update({ name: "actions/checkout", type: "direct:production", updateType, group: "actions" });

  it.each([PATCH, MINOR])(
    "lets %s merge: the checks of the pull request run with the new action",
    (updateType) => {
      expect(reasonToWait(action(updateType), ACTIONS_BRANCH)).toBeNull();
    },
  );

  it("holds a major version", () => {
    expect(reasonToWait(action(MAJOR), ACTIONS_BRANCH)).toBe("it is a major version");
  });
});

describe("reasonToWait, for everything else", () => {
  it.each([
    "dependabot/docker_compose/containers-0a1b2c3d4e",
    "dependabot/docker/node-24.1.0",
    "dependabot/pip/requests-2.33.0",
    "dependabot",
    "dependabot/",
    "fix/npm_and_yarn/vitest-5.1.2",
    "npm_and_yarn",
    "",
  ])("holds each update on the branch '%s'", (branch) => {
    expect(reasonToWait(update({ name: "axllent/mailpit" }), branch)).toBe(
      "no check of a pull request judges an update of this kind",
    );
  });
});

describe("parseUpdates", () => {
  it("reads the list of a message with one update and no group, as in pull request 6", () => {
    const message = [
      "chore(deps): Bump eslint from 9.39.5 to 10.15.0",
      "",
      "Bumps [eslint](https://github.com/eslint/eslint) from 9.39.5 to 10.15.0.",
      "- [Release notes](https://github.com/eslint/eslint/releases)",
      "- [Commits](https://github.com/eslint/eslint/compare/v9.39.5...v10.15.0)",
      "",
      "---",
      "updated-dependencies:",
      "- dependency-name: eslint",
      "  dependency-version: 10.15.0",
      "  dependency-type: direct:development",
      "  update-type: version-update:semver-major",
      "...",
      "",
      TRAILER,
    ].join("\n");
    expect(parseUpdates(message)).toEqual([
      { name: "eslint", type: "direct:development", updateType: MAJOR, group: "", newVersion: "10.15.0" },
    ]);
  });

  it("reads each update of a group, and a name in quotes", () => {
    const updates = [
      update({ name: "@clerk/nextjs", type: "direct:production", newVersion: "7.10.10" }),
      update({ name: "@clerk/backend", updateType: MINOR, newVersion: "3.33.1" }),
      update(),
    ];
    expect(parseUpdates(messageOf(updates))).toEqual(updates);
  });

  it("reads a value in single quotes, which is how a version such as 5.0 comes", () => {
    const lines = ["- dependency-name: vitest", "  dependency-version: '5.0'", "  dependency-type: indirect"];
    expect(parseUpdates(messageWith([...lines, `  update-type: ${PATCH}`]))).toEqual([
      { name: "vitest", type: "indirect", updateType: PATCH, group: "", newVersion: "5.0" },
    ]);
  });

  it("reads a message with Windows line ends, and one with no trailer", () => {
    expect(parseUpdates(messageOf([update()]).replaceAll("\n", "\r\n"))).toEqual([update()]);
    expect(parseUpdates(messageOf([update()]).replace(TRAILER, ""))).toEqual([update()]);
  });

  it("keeps an update that has no version", () => {
    const lines = listEntry(update()).filter((line) => !line.includes("dependency-version"));
    expect(parseUpdates(messageWith(lines))).toEqual([update({ newVersion: "" })]);
  });

  const entry = listEntry(update());
  it.each([
    ["no list", "chore(deps): Bump vitest from 5.1.1 to 5.1.2"],
    ["an empty text", ""],
    ["an empty list", messageWith([])],
    ["a list with no header", messageWith(entry).replace("updated-dependencies:\n", "")],
    ["a list with no start line", ["updated-dependencies:", ...entry, "..."].join("\n")],
    ["a list with another header", messageWith(entry).replace("updated-dependencies:", "other-things:")],
    ["a list with no end", messageWith(entry).replace("\n...\n", "\n")],
    ["an end before the start", `...\n${messageWith(entry).replace("\n...\n", "\n")}`],
    ["two lists", `${messageWith(entry)}\n${messageWith(entry)}`],
    ["a second start line", messageWith(entry).replace("Updates `vitest`", "---\nUpdates `vitest`")],
    ["a second end line", messageWith(entry).replace("Updates `vitest`", "...\nUpdates `vitest`")],
    ["text after the list that is no trailer", `${messageWith(entry)}\nupdate-type: ${PATCH}`],
    ["a line of another form in the list", messageWith([...entry, "  # a comment"])],
    ["a nested value", messageWith([...entry, "    more: value"])],
    ["a continuation before the first update", messageWith(entry.slice(1))],
    ["a key two times in one update", messageWith([...entry, `  update-type: ${PATCH}`])],
    ["a quote that does not close", messageWith(['- dependency-name: "vitest', ...entry.slice(1)])],
    ["a single quote character", messageWith(["- dependency-name: '", ...entry.slice(1)])],
    ["a value with an escape", messageWith(['- dependency-name: "vi\\"test"', ...entry.slice(1)])],
    ["a quote inside a value", messageWith(["- dependency-name: vi'test", ...entry.slice(1)])],
    ["an update with no name", messageWith(["- dependency-version: 5.1.2", ...entry.slice(2)])],
    ["an update with no type", messageWith(entry.filter((line) => !line.includes("dependency-type")))],
    ["an update with no update type", messageWith(entry.filter((line) => !line.includes("update-type")))],
    ["one broken update after a good one", messageWith([...entry, "- dependency-name: convex"])],
  ])("gives null for %s", (_name, message) => {
    expect(parseUpdates(message)).toBeNull();
  });
});

describe("dependabotMessage", () => {
  it("gives the message of one commit from Dependabot with a verified signature", () => {
    expect(dependabotMessage(JSON.stringify([commit(DEPENDABOT, true, "the message")]))).toBe("the message");
  });

  it("gives null if GitHub did not verify the signature", () => {
    expect(dependabotMessage(JSON.stringify([commit(DEPENDABOT, false)]))).toBeNull();
  });

  it.each(["a-person", "dependabot", null])("gives null for a commit of the author %s", (login) => {
    expect(dependabotMessage(JSON.stringify([commit(login, true)]))).toBeNull();
  });

  it("gives null after a person added a commit, for example with the button 'Update branch'", () => {
    expect(
      dependabotMessage(JSON.stringify([commit(DEPENDABOT, true), commit("a-person", true)])),
    ).toBeNull();
  });

  it("gives null for two commits from Dependabot, which Dependabot does not make", () => {
    expect(
      dependabotMessage(JSON.stringify([commit(DEPENDABOT, true), commit(DEPENDABOT, true)])),
    ).toBeNull();
  });

  it.each([
    ["no text", undefined],
    ["an empty text", ""],
    ["a text that is not JSON", "<html>"],
    ["an empty list", "[]"],
    ["an error answer of the API", '{"message":"Not Found"}'],
    ["a list of something else", '["dependabot[bot]"]'],
    [
      "a commit with no verification",
      JSON.stringify([{ author: { login: DEPENDABOT }, commit: { message: "m" } }]),
    ],
    ["a message that is no text", JSON.stringify([commit(DEPENDABOT, true, 1)])],
  ])("gives null for %s", (_name, json) => {
    expect(dependabotMessage(json)).toBeNull();
  });
});

describe("decide", () => {
  /** The updates of pull request 3, as Dependabot listed them in its commit message on 2026-12-03. */
  const PULL_REQUEST_3: UpdatedDependency[] = [
    update({ name: "@clerk/nextjs", type: "direct:production", newVersion: "7.10.10" }),
    update({ name: "react", type: "direct:production", newVersion: "19.3.1" }),
    update({ name: "@types/react", newVersion: "19.3.3" }),
    update({ name: "react-dom", type: "direct:production", newVersion: "19.3.1" }),
    update({ name: "@clerk/backend", updateType: MINOR, newVersion: "3.33.1" }),
    update({ name: "@clerk/testing", newVersion: "2.3.9" }),
    update({ name: "@tailwindcss/turbopack", newVersion: "4.3.5" }),
    update({ name: "@types/node", newVersion: "24.19.4" }),
    update({ name: "@vitest/coverage-v8", newVersion: "5.1.2" }),
    update({ name: "convex-test", newVersion: "0.0.75" }),
    update({ name: "tailwindcss", newVersion: "4.3.5" }),
    update({ name: "vitest", newVersion: "5.1.2" }),
  ];

  it("lets a pull request merge if each of its updates can merge", () => {
    const decision = decide({ branch: APP_BRANCH, commitsJson: commitsOf(PULL_REQUEST_3) });
    expect(decision.autoMerge).toBe(true);
    expect(decision.summary[0]).toBe("### This pull request merges by itself when the checks pass");
    expect(decision.summary.filter((line) => line.endsWith("| Can merge |"))).toHaveLength(
      PULL_REQUEST_3.length,
    );
    expect(decision.summary).toContain("| `@clerk/nextjs` | 7.10.10 | Can merge |");
  });

  it("holds the pull request if one update waits, and says which one and why", () => {
    const next = update({
      name: "next",
      type: "direct:production",
      updateType: MINOR,
      group: "next",
      newVersion: "16.5.0",
    });
    const lint = update({
      name: "eslint-config-next",
      updateType: MINOR,
      group: "next",
      newVersion: "16.5.0",
    });
    const decision = decide({
      branch: "dependabot/npm_and_yarn/next-0a1b2c3d4e",
      commitsJson: commitsOf([lint, next]),
    });
    expect(decision.autoMerge).toBe(false);
    expect(decision.summary[0]).toBe("### This pull request waits for the owner");
    expect(decision.summary).toContain(
      "| `next` | 16.5.0 | Waits: it is a minor version of a package that is not a development dependency |",
    );
    expect(decision.summary).toContain("| `eslint-config-next` | 16.5.0 | Can merge |");
  });

  it("holds a pull request that a person changed, whatever it updates", () => {
    const commits = [
      commit(DEPENDABOT, true, messageOf(PULL_REQUEST_3)),
      commit("a-person", true, "Merge branch 'main'"),
    ];
    const decision = decide({ branch: APP_BRANCH, commitsJson: JSON.stringify(commits) });
    expect(decision).toEqual({
      autoMerge: false,
      summary: [
        "### This pull request waits for the owner",
        "",
        "It does not hold exactly one commit from Dependabot with a verified signature.",
      ],
    });
  });

  it("holds a pull request if the commit message has no list of updates", () => {
    const commits = JSON.stringify([
      commit(DEPENDABOT, true, "chore(deps): Bump vitest from 5.1.1 to 5.1.2"),
    ]);
    expect(decide({ branch: APP_BRANCH, commitsJson: commits })).toEqual({
      autoMerge: false,
      summary: [
        "### This pull request waits for the owner",
        "",
        "The commit message does not end with one list of updates in the form of Dependabot.",
      ],
    });
  });

  it.each([undefined, "", "main"])("holds a pull request on the branch '%s'", (branch) => {
    const decision = decide({ branch, commitsJson: commitsOf([update()]) });
    expect(decision.autoMerge).toBe(false);
    expect(decision.summary.at(-1)).toBe(
      "| `vitest` | 5.1.2 | Waits: no check of a pull request judges an update of this kind |",
    );
  });

  it("holds a pull request if nothing is known about it", () => {
    expect(decide({ branch: undefined, commitsJson: undefined }).autoMerge).toBe(false);
  });

  it("keeps a value with table characters inside its cell", () => {
    const odd = update({ name: "a|b`c", newVersion: "1|2" });
    const decision = decide({ branch: APP_BRANCH, commitsJson: commitsOf([odd]) });
    expect(decision.summary.at(-1)).toBe("| `a b c` | 1 2 | Can merge |");
  });
});
