# LendLoop

**Borrow what you need. Lend what you don't.**

LendLoop is a tool-lending board for a neighborhood. Neighbors list the tools
they can lend, ask to borrow from each other, and get notifications and
overdue reminders from automated workflows.

A demonstration runs at <https://www.lendloop.app>. Its email goes through
n8n on AWS and Amazon SES. Three [demo neighbors](#demo-neighbors) are on its
board. Sign up and ask one of them for a tool: the approval comes after 30
seconds, with an email. See [Deployment](#deployment).

![The public page: a green pegboard with the tagline and the tools that are free to borrow](docs/images/home.png)

| Part                   | Technology                                                              |
| ---------------------- | ----------------------------------------------------------------------- |
| Web app                | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4           |
| Sign-in                | Clerk                                                                   |
| Data and backend logic | Convex                                                                  |
| Workflow automation    | n8n, self-hosted: Docker Compose locally, one EC2 instance on AWS (CDK) |
| Tests                  | Vitest with `convex-test` and Testing Library, Playwright               |

## What to look at first

- **The backend enforces every access rule, and a test proves it for each
  function.** Six builders name who can call a function. A test finds every
  function that a browser can reach, and calls it as each kind of caller that
  it must refuse. See [Access control](#access-control).
- **The n8n integration never sends a message twice by itself, and an admin
  sees each miss.** Convex writes an outbox row in the same transaction as
  the change, n8n must claim a message before it sends it, and each direction
  has its own HMAC secret. Only an admin can send a message again. See
  [Automation with n8n](#automation-with-n8n).
- **Each audience gets only the fields that its task needs.** The public page
  gets a name and a category. No query returns a member's stored email
  address to a browser. See [Security and privacy](#security-and-privacy).
- **The tests are the proof.** Unit tests keep coverage at 100%, and the
  end-to-end tests use the real stack with nothing mocked. See
  [Tests](#tests).
- **The limits are written down.** [Known limits](#known-limits) and the
  [production notes](docs/production.md) say what this project does not do.

## Contents

- [Where each requirement is](#where-each-requirement-is)
- [Run it locally](#run-it-locally)
- [Environment variables](#environment-variables)
- [Tests](#tests)
- [Architecture](#architecture)
- [Explore the code as a map](#explore-the-code-as-a-map)
- [Access control](#access-control)
- [Automation with n8n](#automation-with-n8n)
- [Security and privacy](#security-and-privacy)
- [Design](#design)
- [Deployment](#deployment)
- [Known limits](#known-limits)
- [License](#license)

## Where each requirement is

LendLoop was built from a written brief. This table maps each item of the
brief to the code that does it.

| Requirement                                               | Where                                                                                                                              |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Public page with name, tagline, and sign-in button        | [`src/app/page.tsx`](src/app/page.tsx)                                                                                             |
| Read-only list of available tools, name and category only | [`convex/tools.ts`](convex/tools.ts) `listAvailable`, [`available-board.tsx`](src/components/board/available-board.tsx)            |
| List, edit, and delete a tool                             | [`convex/tools.ts`](convex/tools.ts), [`listings-screen.tsx`](<src/app/(app)/listings/listings-screen.tsx>)                        |
| Request, approve, decline, cancel, mark returned          | [`convex/loans.ts`](convex/loans.ts), [`convex/model/loans.ts`](convex/model/loans.ts)                                             |
| All tools with availability, filter by category           | [`browse-screen.tsx`](<src/app/(app)/browse/browse-screen.tsx>)                                                                    |
| My listings, My requests, Incoming requests               | [`src/app/(app)`](<src/app/(app)>)                                                                                                 |
| Roles `admin` and `user`, enforced in Convex              | [`convex/functions.ts`](convex/functions.ts), [`convex/model/auth.ts`](convex/model/auth.ts), [`convex/admin.ts`](convex/admin.ts) |
| Unit tests with full coverage                             | `*.test.ts` and `*.test.tsx` next to the code, `npm test`                                                                          |
| Playwright end-to-end tests                               | [`e2e/`](e2e)                                                                                                                      |
| n8n workflow: request notification                        | [`n8n/workflows/loan-notifications.json`](n8n/workflows/loan-notifications.json)                                                   |
| n8n workflow: overdue reminders                           | [`n8n/workflows/overdue-reminders.json`](n8n/workflows/overdue-reminders.json)                                                     |
| n8n error workflow                                        | [`n8n/workflows/error-handler.json`](n8n/workflows/error-handler.json)                                                             |
| Signed payloads in both directions                        | [`convex/lib/signature.ts`](convex/lib/signature.ts), [`convex/automation/`](convex/automation)                                    |
| Idempotent write-backs                                    | [`shared/notifications.ts`](shared/notifications.ts) `applyReport`, [`convex/automation/inbound.ts`](convex/automation/inbound.ts) |
| Retries and visible failures                              | [`convex/automation/dispatch.ts`](convex/automation/dispatch.ts), the admin page                                                   |
| Bonus: automation activity on each loan                   | [`activity-list.tsx`](src/components/loans/activity-list.tsx)                                                                      |
| Contract between Convex and n8n                           | [`docs/automation-contract.md`](docs/automation-contract.md)                                                                       |
| Production notes                                          | [`docs/production.md`](docs/production.md)                                                                                         |

## Run it locally

You need Node.js 22.18 or later and Docker. You do not need a Convex account
or a Clerk account: both tools can create a local or temporary setup.

Use two terminals. Terminal A keeps Convex running. Terminal B does the rest.

**1. Install the packages and create the settings file.**

```bash
npm ci
cp .env.example .env.local
```

`npm ci` installs the versions of the lockfile and does not change it.

**2. Start Convex.** Run this command in terminal A and keep it open.

```bash
npx convex dev
```

Convex asks if you want to log in or to continue without an account. Both
work. Without an account, the Convex backend runs on your machine and stores
its data in `.convex/`. The command adds the Convex URLs to `.env.local`.

The first push fails with a message about `CLERK_JWT_ISSUER_DOMAIN`. That is
correct. Step 4 sets the variable and Convex pushes again by itself.

**3. Get Clerk keys.** Use one of these two options, in terminal B.

- No Clerk account: this command creates a temporary Clerk application and
  writes its keys to `.env.local`.

  ```bash
  npx clerk@latest init --accountless --framework next --pm npm --no-skills -y
  ```

- Your own Clerk application: copy the publishable key and the secret key
  from the Clerk dashboard into `.env.local`.

**4. Connect Clerk to Convex.**

```bash
npm run setup:clerk
```

The script creates the Clerk JWT template named `convex` and sets
`CLERK_JWT_ISSUER_DOMAIN` on the Convex deployment.

**5. Connect n8n to Convex and start n8n.**

```bash
npm run setup:automation
docker compose up -d
```

The script creates `n8n/.env` with new random secrets and gives Convex the two
shared secrets and the webhook URL. Docker Compose then starts n8n and
Mailpit. A one-time init service creates the n8n credentials, imports the
three workflows, and publishes them.

**6. Start the app.**

```bash
npm run dev
```

| Address                 | What                                                                                                  |
| ----------------------- | ----------------------------------------------------------------------------------------------------- |
| <http://localhost:3000> | LendLoop                                                                                              |
| <http://localhost:8025> | Mailpit: every email that n8n sends. No email leaves your machine.                                    |
| <http://localhost:5678> | n8n. The first visit asks you to create the owner account. Do that now. The workflows run without it. |

### Useful next steps

Put some tools on the board. [Demo neighbors](#demo-neighbors) says what
this does.

```bash
npx convex run seed:demo
```

Make yourself an admin. Sign in to the app first, then run:

```bash
npx convex run users:setRole '{"email":"user@example.com","role":"admin"}'
```

The notes in [`n8n/README.md`](n8n/README.md) show how to see an overdue
reminder, how to edit a workflow and export it without secrets, and what to
change for a Convex cloud deployment or for Linux.

### Demo neighbors

A new board is empty, and a visitor with one account cannot see a whole loan:
somebody else must approve the request. The seed solves both. It puts three
demo neighbors and their 13 tools on the board.

```bash
npx convex run seed:demo     # adds what is missing. A second run adds nothing.
npx convex run seed:clear    # removes the demo neighbors and their tools
```

A demo neighbor is a row in the `users` table with no Clerk account, so
nobody can sign in as one. Three rules apply to it:

- **No email.** LendLoop records no notification for a demo neighbor and
  sends none. Its address is in the reserved `example.com` domain, where an
  email would bounce.
- **An answer without a person.** A demo neighbor answers a request after 30
  seconds. It approves, or it declines if it cannot approve: the tool is out,
  or the dates are over. It takes the tool back 10 minutes after the
  approval. The member gets the same emails as from a member who lends, and
  the page changes with no reload.
- **A label.** The dialog of a tool says that its lender is a demo neighbor,
  and what the answer will be, before the member asks.

A demo neighbor never asks to borrow. To see the lender's side, with the
request email and **Incoming requests**, use a second account.

`seed:clear` works like an admin who removes a listing. It declines an open
request and tells the member, cancels a loan that is out, and keeps the
history of each member. It does not touch a member or a member's listing.

Only a new request gets an answer. If your data has demo neighbors from an
older version of the code, with requests that are still open, run
`seed:clear` and then `seed:demo`.

The functions are internal, so the app and the internet cannot call them. On
a deployment, a person with access runs them: `npx convex run --prod seed:demo`
in a folder that is linked to the Convex project, or **Run Function** on the
Functions page of the Convex dashboard.

The code is in [`convex/seed.ts`](convex/seed.ts),
[`convex/demoNeighbors.ts`](convex/demoNeighbors.ts), and
[`convex/model/demoNeighbors.ts`](convex/model/demoNeighbors.ts).

## Environment variables

No secret is in the repository. `.env.local` and `n8n/.env` are in
`.gitignore`. The setup steps create both files.

| Place                 | Read by                            | Holds                                                                                                                            |
| --------------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `.env.local`          | Next.js and the command-line tools | The Convex address and the Clerk keys                                                                                            |
| The Convex deployment | Convex functions                   | The token issuer, the n8n address, two shared secrets                                                                            |
| `n8n/.env`            | Docker Compose                     | The n8n encryption key, the same two secrets, the addresses of Convex and of the app, the sender, the SMTP server, the time zone |

[`docs/environment.md`](docs/environment.md) lists every variable: which one
is a secret, what sets it, and what it is for.

## Tests

```bash
npm test              # unit tests with coverage. Fails under 100%.
npm run test:watch    # unit tests in watch mode
npm run test:e2e      # Playwright end-to-end tests
npm run lint          # ESLint
npm run type-check    # TypeScript, for the app and for convex/
npm run format:check  # Prettier
```

### Unit tests

`npm test` needs nothing running. It has three parts, one for each runtime:

| Part     | Runs                                                                                                                                                                       | With                                                           |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `convex` | Every Convex function, HTTP action, and scheduled job                                                                                                                      | `convex-test`, an in-memory Convex backend in the edge runtime |
| `shared` | Pure logic: dates, loan rules, the notification state machine, the UI helpers in `src/lib`, the helpers of the end-to-end tests, and the target check of the setup scripts | Node.js                                                        |
| `ui`     | Every React component in `src/components`, and the `useNow` hook                                                                                                           | jsdom and Testing Library                                      |

Coverage is 100% of statements, branches, functions, and lines for
`convex/`, `shared/`, `src/lib/`, and `src/components/`. `npm test` fails
below that, and so does the CI job. Five Convex configuration files hold no
logic and are not counted: `auth.config.ts`, `convex.config.ts`, `crons.ts`,
`http.ts`, and `schema.ts`. Pages and screens in `src/app/` only connect
components to Convex queries. The end-to-end tests cover them.

Two tests are worth a look:

- [`convex/access.test.ts`](convex/access.test.ts) reads the real Convex
  modules and finds every function that a browser can call. It fails if a
  function has no access rule in the test, if a function returns an undeclared
  shape, or if a non-admin function takes a user ID. Then it calls every
  function as a visitor, every member and admin function as a session without
  a user row, and every admin function as a member and as an admin.
- [`shared/notifications.test.ts`](shared/notifications.test.ts) checks every
  combination of state and report against the table in the contract.

The CDK app in [`infra/`](infra) is a package of its own, with its own tests:

```bash
cd infra
npm ci
npm test                                                            # stack, settings, host files, connect script
npx cdk synth --strict -c deployment=deployment.example.json        # needs no AWS account
```

Those tests build the CloudFormation template and check it: one open port,
no SSH, an encrypted disk, a role that reads four secrets and no other. They
also run the script that writes the secrets into memory on the instance,
with a stand-in for the AWS CLI.

### End-to-end tests

The end-to-end tests use the real stack: Next.js, Clerk, Convex, and, if it
runs, n8n with Mailpit. Nothing is mocked.

```bash
npx playwright install chromium   # one time
npm run test:e2e
```

- Steps 1 to 4 of the local setup must be done. Playwright starts
  `npx convex dev` and `npm run dev` if they are not running.
- The setup creates three Clerk test users with `+clerk_test` addresses and
  signs them in with one-time tokens. Each account gets a random password
  that nobody keeps. The setup saves the three signed-in sessions in
  `playwright/.clerk/`, where only the owner of the files can read them.
- One test account is an admin during a run. The setup gives it the role,
  and the teardown takes the role away. A run that you stop by hand skips the
  teardown, and the account then stays an admin until the next run ends.
- The tests refuse a target that is not your machine. Before anything starts,
  `playwright.config.ts` checks the app address, the Convex address, and the
  Clerk key. Before the first write through the Convex CLI, the tests ask the
  CLI which deployment it selects. [`e2e/support/target.ts`](e2e/support/target.ts) has
  both rules and the override.
- The automation tests need step 5. They are skipped, with a message, if n8n
  and Mailpit do not answer.
- The tests use your development data. They create tools with a unique code in
  the name and delete them at the end. Finished loans stay in the history.
  Two automation tests use the demo neighbors and add them if they are
  missing. The demo neighbors stay.

| File                                               | Checks                                                                                                                                                                                                     |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`e2e/public.spec.ts`](e2e/public.spec.ts)         | The public page, the redirect of signed-out visitors, and that the backend gives a visitor nothing but names and categories                                                                                |
| [`e2e/lending.spec.ts`](e2e/lending.spec.ts)       | One tool through its whole life, with a lender and a borrower in two browsers                                                                                                                              |
| [`e2e/roles.spec.ts`](e2e/roles.spec.ts)           | What a member and an admin can do. It also calls the backend directly with a member's real session token, the way an attacker with an account would.                                                       |
| [`e2e/automation.spec.ts`](e2e/automation.spec.ts) | Real emails for a request and an approval, a forged webhook, a failed run that reaches the admin page, a reminder that is sent one time on two runs, and a demo neighbor that approves a request by itself |

### Checks on a pull request

`main` takes a change only through a pull request. A ruleset of the GitHub
repository refuses a direct push, a force push, and the deletion of the
branch. Nobody is on its bypass list, and that includes the owner. A merge to
`main` deploys the app, so these checks are the gate before production.

A pull request merges when each check passes on a branch that has the newest
`main`:

| Check                                  | What it does                                                                                                                                              |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Format, lint, types, unit tests        | `format:check`, `lint`, `type-check`, and `npm test`, which fails under 100% coverage                                                                     |
| App build                              | `npm run build` with placeholder settings                                                                                                                 |
| Infrastructure types, tests, synthesis | `type-check` and `npm test` in `infra/`, and `cdk synth --strict` with the cdk-nag rules                                                                  |
| Dependency review                      | Fails if the pull request brings in a package version with a known vulnerability of moderate severity or higher. A development dependency does not count. |
| CodeQL                                 | GitHub reads the TypeScript, the Python script of the AWS host, and the workflows. An alert of high severity in the pull request blocks the merge.        |

The first four are jobs in [`.github/workflows/`](.github/workflows). CodeQL
runs from the settings of the repository. None of these jobs uses a secret,
so a pull request from a fork and one from Dependabot run the same checks.

The end-to-end tests are not among the checks, because they need Clerk keys
and a Convex deployment. Run them on your machine before you open the pull
request.

The merge is a merge commit. The repository allows no squash and no rebase.
Both give each commit a new ID, and [`.ua/meta.json`](.ua/meta.json) names
the commit that the knowledge graph describes.

[Dependabot](.github/dependabot.yml) opens pull requests for new versions:
on Monday for the packages of the app, on Tuesday for the packages of
`infra/`, on Wednesday for the actions of the workflows, and each month for
the container images of Mailpit and Caddy. A new version waits 7 days before
Dependabot proposes it. Dependabot proposes no major version: the owner
takes one by hand, and `npm outdated` shows what is available. A fix for a
known vulnerability is the exception to both rules. Dependabot does not
update n8n: [`docs/n8n-on-aws.md`](docs/n8n-on-aws.md#operate) says how to do
that.

Some of these pull requests merge with no person. The workflow
[`dependabot-auto-merge.yml`](.github/workflows/dependabot-auto-merge.yml)
turns on the auto-merge of GitHub for a pull request, and GitHub then merges
it when each check of the table above has passed. A check that fails stops
the merge. The rule is in
[`scripts/support/auto-merge-policy.mts`](scripts/support/auto-merge-policy.mts):
an update merges by itself only if those checks can judge it, and only if it
waited the 7 days.

| Update                                                                      | Patch version | Minor version |
| --------------------------------------------------------------------------- | ------------- | ------------- |
| The app: a package that is not a development dependency                     | Merges        | Waits         |
| The app: Tailwind, a development dependency that writes the CSS that ships  | Merges        | Waits         |
| The app: each other development dependency                                  | Merges        | Merges        |
| `infra/`: each package. A merge deploys nothing there.                      | Merges        | Merges        |
| The workflows: each action. The checks of the pull request run with it.     | Merges        | Merges        |
| The container images of Mailpit and Caddy. No check runs a container image. | Waits         | Waits         |
| A fix for a known vulnerability. It did not wait the 7 days.                | Waits         | Waits         |

A major version waits, and so does a pull request that holds a commit of a
person. The rule knows a fix for a known vulnerability by its group:
Dependabot puts each version update into a group of
[`dependabot.yml`](.github/dependabot.yml), and a fix comes with no group. A
pull request that waits is for the owner: run the end-to-end tests on it
before you merge it.

The settings give one pull request a day that can merge by itself: one group
of the app, then `infra/`, then the actions. The reason is that a merge
leaves each other open pull request behind `main`, and `main` takes no pull
request that is behind. Dependabot rebases a pull request that is in conflict
with `main`, and it can leave one that is only behind as it is. For such a
pull request, write the comment `@dependabot rebase`. The button "Update
branch" adds a commit of a person, and then the pull request waits.

### The check after a deployment

No check of a pull request runs the app in a browser. So the workflow
[`production-check.yml`](.github/workflows/production-check.yml) reads the
live site after each deployment. Vercel reports each deployment to GitHub,
and that report starts the workflow. An automatic merge starts it too.

```bash
npm run check:production
```

The check is
[`e2e/production/public-pages.check.ts`](e2e/production/public-pages.check.ts).
A browser loads the public page, opens the sign-in form, and asks for a
member page. The check passes if Next.js serves the page, Convex answers the
server and the browser, and Clerk shows its form and guards the member page.
It signs in nowhere, it writes nothing, and it needs no secret.

If the check fails, or if Vercel reports a failed deployment, the workflow
opens an issue with the label `production-check` and assigns it to the owner.
The issue says how to go back to the deployment before.

The check comes after the deployment. It finds a broken public page some
minutes later, and it does not test a flow of a signed-in member. The
end-to-end tests do that, on a developer's machine.

### What was verified, and how

| Check                                                      | Result                                                                                                                                                                                                                                                                                                                                                                                                                      | Last run                                                  |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `npm test`                                                 | 842 unit tests pass with 100% coverage                                                                                                                                                                                                                                                                                                                                                                                      | 2026-12-09                                                |
| `npm run lint`, `type-check`, `format:check`, `build`      | Pass. The build prints one warning, which is in [Known limits](#known-issues-in-dependencies).                                                                                                                                                                                                                                                                                                                              | 2026-12-09                                                |
| `npm run test:e2e` with the Docker stack running           | All 32 tests pass, the automation tests included. Playwright counts 38, with the five steps of the setup and the teardown.                                                                                                                                                                                                                                                                                                  | 2026-12-02                                                |
| A new clone in an empty directory                          | `npm ci`, lint, type-check, and `npm test` pass, for the app and for `infra/`. Setup steps 1, 2, 4, and the script of step 5 worked as written in a new clone on 2026-11-22. On 2026-12-02 the two setup scripts ran again in the development folder, not in a new clone.                                                                                                                                                   | 2026-12-02                                                |
| `npm test` and `cdk synth --strict` in `infra/`            | 112 tests pass with 100% coverage. The stack passes the AWS Solutions rules of cdk-nag, with seven findings that the stack accepts, each with its reason in the code.                                                                                                                                                                                                                                                       | 2026-12-02                                                |
| The n8n stack on AWS, from outside and through the AWS API | The health address answers 200, the editor address 404, and an unsigned webhook 401. The connect step changed both shared secrets and restarted n8n on 2026-12-01. A stack deployment on 2026-12-02 put the corrected workflow files on the host: n8n imported them, and no file on the host sets `saveDataSuccessExecution`. No alarm fires.                                                                               | 2026-12-02                                                |
| One loan on the live site, with a demo neighbor            | The owner of the site asked a demo neighbor for a tool. The demo neighbor approved the request and took the tool back 10 minutes later. For each of the two events, n8n accepted the signed webhook from Convex with status 202 and logged no error, and Amazon SES counted one email sent and one delivered in that minute, with no bounce. Both emails arrived in the inbox. The tool left the public page and came back. | 2026-12-02                                                |
| GitHub Actions on Linux                                    | Format, lint, type-check, `npm test`, and a build with placeholder settings for the app. Type-check, `npm test`, and `cdk synth` for `infra/`. On a pull request, also a review of the dependencies that it changes. See [Checks on a pull request](#checks-on-a-pull-request).                                                                                                                                             | Every pull request, and every merge to `main` by a person |
| The rule for Dependabot merges                             | 109 unit tests of the rule pass, and they read the Dependabot settings. The script gave the expected decision for the real branch names and commit messages of pull requests 3, 6, and 7 of this repository. No pull request has merged by itself yet.                                                                                                                                                                      | 2026-12-09                                                |
| The check of the production site                           | `npm run check:production` passed against the live site from a developer's machine: 3 tests. With Convex made unreachable for the browser, 1 test failed. With Clerk made unreachable, 2 tests failed. The workflow has not run yet: GitHub starts it only from `main`.                                                                                                                                                     | 2026-12-09                                                |
| Secrets                                                    | No secret value and no key pattern is in a tracked file or in a commit                                                                                                                                                                                                                                                                                                                                                      | 2026-12-01                                                |

AI review agents (Claude Code subagents) read the code after the tests were
green: three reviews on 2026-11-22, and on 2026-11-25 two security audits, a
check of each claim in this file, and a review of the fixes. No round found a
way around the access rules. The audits found that a member could send email
without limit, that the name rules accepted a sentence, and that the test
setup checked the app address only. The last review found three gaps in the
fixes. All of that is fixed, with tests. What remains is in
[Known limits](#known-limits) and in the [production notes](docs/production.md).

On 2026-12-02, six review agents compared every document with the code,
statement by statement. They reported about 100 statements that were wrong,
out of date, or stronger than the code. Each report was checked against the
code before a change, and two were not errors. The others are corrected. Two
reports were about the code and not about the text: a first name with hyphens
passed the word limit through the full name, and the workflow files told n8n
on AWS to save successful executions. Both are fixed, each with a test that
failed first. One more agent then reviewed the code of the demo neighbors. It
found no way for a browser to reach that code and no way for a member to
count as a demo neighbor. It found two more places that pick the recipient of
an email, and a request that could stay open with nobody to answer it. Those
are fixed in the same way.

## Architecture

```mermaid
flowchart LR
  B["Browser<br/>Next.js App Router"]
  C["Clerk<br/>sessions"]

  subgraph CX["Convex"]
    F["Queries and mutations<br/>role and ownership checks"]
    D[("Tables")]
    O["Outbox dispatcher<br/>action with retries"]
    H["HTTP actions<br/>HMAC check"]
  end

  subgraph N["n8n"]
    W1["Loan notifications"]
    W2["Overdue reminders<br/>daily"]
    W3["Error handler"]
  end

  M["SMTP<br/>Mailpit in development"]

  B -- "sign-in" --> C
  B -- "token, live queries" --> F
  F --- D
  F -- "schedules" --> O
  O -- "signed webhook" --> W1
  W1 -- "signed claim and result" --> H
  W2 -- "signed fetch, claim, result" --> H
  W3 -- "signed error report" --> H
  H --- D
  W1 --> M
  W2 --> M
```

Convex owns all state and all rules. The browser calls Convex functions
directly over a WebSocket, and every query is live: when a lender approves a
request, the borrower's page changes without a reload. Next.js renders the
pages and holds no data of its own. Its server calls one Convex function, the
public query `tools:listAvailable`, to put the first tools into the public
page. n8n keeps no record that a decision depends on. It delivers messages
and asks Convex before each one.

### Repository layout

```text
convex/               The backend. Everything here runs inside Convex.
  functions.ts        The builders that state who can call a function
  schema.ts           Tables and indexes
  tools.ts loans.ts users.ts admin.ts   The public API, thin
  seed.ts demoNeighbors.ts              Demo data and demo neighbors. Internal functions only.
  model/              Domain logic and access checks
  automation/         Outbox dispatcher, HTTP API for n8n, retention job
  lib/signature.ts    HMAC signing and verification
shared/               Pure TypeScript used by Convex and by the UI
src/app/              Next.js routes. (app)/ is the signed-in area.
src/components/       Presentational React components, each with tests
src/lib/              UI helpers: date text, loan presentation
n8n/                  Workflow JSON, init scripts, operator notes
e2e/                  Playwright tests, and the check of the production site
scripts/              Setup scripts for Clerk and for the automation, and the rule for Dependabot merges
infra/                AWS CDK app: n8n on one EC2 instance, with its own tests
.github/              The workflows for a pull request and for a deployment, and the Dependabot settings
docs/                 The contract, design notes, production notes
.ua/                  A knowledge graph of this repository, made by a plugin
```

### Data model

| Table              | Holds                                     | Notes                                                                              |
| ------------------ | ----------------------------------------- | ---------------------------------------------------------------------------------- |
| `users`            | One row for each person who signed in     | Clerk owns the credentials. This table owns the role.                              |
| `tools`            | Listings                                  | `availability` and a copy of the active loan, so list queries do not read `loans`  |
| `loans`            | A borrow request and the loan it becomes  | `status` is the life cycle. Keeps a copy of the tool name for history.             |
| `notifications`    | Every message that n8n sends for LendLoop | The outbox, the idempotency record, and the source of the activity shown on a loan |
| `automationErrors` | Failed n8n executions                     | Written by the n8n error workflow                                                  |

### The life of a loan

```mermaid
stateDiagram-v2
  [*] --> requested: borrower asks
  requested --> approved: lender approves
  requested --> declined: lender declines
  requested --> cancelled: borrower cancels
  approved --> returned: lender or admin marks returned
  approved --> cancelled: admin removes the listing
  declined --> [*]
  cancelled --> [*]
  returned --> [*]
```

A tool has one approved loan at most. From approval until the lender or an
admin marks the loan as returned, the tool is `on_loan` and its tag on the
board is an outline. Requests for later dates stay possible.

A request is also declined without the lender's word in two cases, each in
the same transaction as its cause: the lender approves another request for
overlapping dates, or the listing is deleted.

Each transition is one Convex mutation, and a Convex mutation is a
serializable transaction. Two approvals for one tool, or one double click,
cannot both succeed: one commits, and Convex reruns the other, which then
fails with a clear message.

"Overdue" is not a stored state. A loan is overdue if it is `approved` and its
end date is before today.

## Explore the code as a map

The folder [`.ua/`](.ua) holds a knowledge graph of this repository. The
[Understand-Anything](https://github.com/Egonex-AI/Understand-Anything) plugin
for Claude Code made it from the code, the documents, and the n8n workflows.
A local viewer shows each file as a node with a summary, shows each import,
call, test, and document as a link, and has a guided tour of the system.

![The graph viewer with the file dispatch.ts selected. The panel on the right shows the summary, the tags, and the functions of the file.](docs/images/knowledge-graph.png)

To open the viewer, run `/understand-dashboard` in Claude Code with the
plugin. [`docs/knowledge-graph.md`](docs/knowledge-graph.md) has the setup, a
guide to the viewer, and the steps that keep the graph current.

A language model wrote the summaries. If a summary and the code disagree, the
code is correct.

## Access control

The rules:

| Role    | Can                                                                                                                                                      |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Visitor | See the name and the category of available tools                                                                                                         |
| `user`  | Create, edit, and delete their own listings. Ask to borrow. Cancel their own open request. Approve, decline, and mark returned for their own tools.      |
| `admin` | Everything a user can, and: remove any listing, see all loans, mark a loan as returned, mark a lender as Trusted Lender, see and retry failed automation |

How the code enforces them:

1. **Every public Convex function is built with a builder that names its
   caller.** [`convex/functions.ts`](convex/functions.ts) exports
   `publicQuery`, `identityMutation`, `userQuery`, `userMutation`,
   `adminQuery`, and `adminMutation`. `publicQuery` makes no check, and its
   name says so. Each other builder runs its check before the handler. ESLint
   refuses the raw `query`, `mutation`, and `action` builders in every other
   file. A lint rule can be turned off, so a test is the guarantee:
   [`convex/access.test.ts`](convex/access.test.ts) fails if a function that
   a browser can call has no access rule in the test.
2. **The caller's identity comes from the verified token only.** No function
   takes a user ID to say who is calling.
3. **A role check is not an ownership check.** Each member function that
   changes a document also loads it and compares its owner with the caller.
   An admin is still not the lender: an admin cannot approve a request or
   edit another person's listing.
4. **A loan is private to its two parties and to admins.** Another member who
   guesses a loan ID gets `NOT_FOUND`, the same answer as for an ID that does
   not exist.
5. **The role lives in the Convex `users` table**, not in the token. A role
   change takes effect on the next call, and the check reads the role in the
   same transaction as the data it guards.
6. **No public function can change a role.** Only the internal function
   `users:setRole` can, and only a person with access to the deployment can
   run it. A new member always starts as `user`.

The UI hides what a person cannot do, for example the Admin link. That is for
clarity only. The tests call the backend directly to prove that the rules hold
without the UI.

Next.js adds two more layers that are conveniences, not the guard: each page
in the signed-in area calls Clerk's `auth.protect()`, and each page renders
its content inside `MemberGate`, which sends a signed-out browser to the
sign-in page.

## Automation with n8n

The full contract, with every field and status code, is in
[`docs/automation-contract.md`](docs/automation-contract.md).

### Workflow 1: loan notifications

This is the request notification of the brief. The same workflow sends the
four other loan events: approved, declined, cancelled, and returned.

```mermaid
sequenceDiagram
  participant U as Lender or borrower
  participant CX as Convex
  participant N as n8n
  participant M as Email

  U->>CX: mutation, for example "approve"
  Note over CX: One transaction: change the loan,<br/>write a queued notification,<br/>schedule the delivery
  CX->>N: POST webhook, HMAC signed
  N->>N: Verify signature on the raw body
  N-->>CX: 202
  N->>CX: POST status "claimed", HMAC signed
  CX-->>N: accepted true, or false for a replay
  N->>M: Send, only if accepted
  N->>CX: POST status "sent" or "failed"
  Note over CX: The loan shows<br/>"Approval notice sent to you"
```

The mutation never calls n8n. It writes a row and schedules the delivery in
the same transaction as the change to the loan. If the mutation fails, there
is no notification. If it commits, the delivery is durable. A slow or broken
n8n cannot fail or slow a person's click.

### Workflow 2: overdue reminders

```mermaid
sequenceDiagram
  participant N as n8n, daily at 09:00 in its time zone
  participant CX as Convex
  participant M as Email

  N->>CX: GET overdue loans, HMAC signed
  CX-->>N: Loans that still need a reminder today
  loop each loan
    N->>CX: POST status "claimed"
    CX-->>N: accepted true, one time before a result
    N->>M: Send reminder
    N->>CX: POST status "sent" or "failed"
  end
```

### Workflow 3: error handler

Both workflows name `LendLoop: error handler` as their error workflow. It
posts the failed execution to Convex, and the admin page lists it.

### Reliability

The design gives at-most-once delivery for each message, with every miss
visible. For a reminder to a neighbor, a duplicate is worse than a delay, and
the next day brings a new reminder anyway.

- **n8n is down.** Convex tries the webhook 5 times in about 43 minutes. Then the
  admin page shows the notification as undeliverable, with the reason, and an
  admin can send it again.
- **An event arrives twice, or a workflow runs twice.** n8n must claim each
  message before it sends it, and Convex accepts one claim before a result.
  After a send that failed, a new claim is possible. After a send that
  worked, none is.
- **n8n stops between the claim and the send.** The admin page shows the
  message after 10 minutes. It may have gone out, so a person decides.
- **The tool comes back during the reminder run.** Convex refuses the claim
  for a loan that is no longer out.

The contract lists all ten [failure modes](docs/automation-contract.md#failure-modes).

## Security and privacy

The main decisions are here. [`docs/security.md`](docs/security.md) has the
full list and says where each rule stops.

- **Convex enforces every rule.** The UI and the page gate in Next.js are
  conveniences. See [Access control](#access-control).
- **Every public function declares the exact shape that it returns.** Convex
  rejects a response with an extra field, so a later change cannot leak one.
- **A person can sign in only with a verified email address.** The Clerk
  token for Convex lives for 5 minutes, and its template adds five claims.
- **Convex and n8n sign every request**, with HMAC-SHA256, a timestamp, and
  one secret for each direction. A signature for one endpoint is not valid
  for another.
- **n8n has narrow power over state.** It cannot create a notification. It
  can claim one that Convex created, and then report it as sent or failed.
- **Text from members is limited before it goes into an email.** A first name
  is letters and a few marks, three words at most. A name or a tool name with
  a link or an address is not accepted, also when the host name is not in
  Latin letters. Apart from that, a tool name is free text.
- **Abuse has two bounds.** Caps limit what one member holds: 50 listings and
  20 open requests. A rate limit stops a loop of ask and cancel, or of list
  and delete: 10 in one go, 20 more over a day. It counts accounts, not
  people.
- **Demo neighbors get no email and cannot sign in.** See
  [Demo neighbors](#demo-neighbors).
- **No secret is in the repository or in a workflow file.** The setup scripts
  generate the secrets and never print them. n8n keeps them in encrypted
  credentials.
- **Every response has headers** against framing, content type guessing, and
  referrer leaks. A content security policy for scripts is not done.
- **`main` takes a change only through a pull request with green checks**,
  and a merge to `main` is the only thing that deploys. See
  [Checks on a pull request](#checks-on-a-pull-request). To report a
  vulnerability in private, see [`SECURITY.md`](SECURITY.md).
- **The end-to-end tests refuse a target that is not on the same machine.**
  Their setup makes a test account an admin, and the teardown takes the role
  away. An override exists for a deployment that holds no real data.

### Who gets which data

Each audience gets the fields that its task needs.

| Audience                         | Gets                                                                                                                                   | Does not get                                                                            |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Visitor, public page             | Tool name and category                                                                                                                 | Owner, description, condition, IDs, tools on loan                                       |
| Member, the board                | Tool details, the owner's first name, the Trusted Lender mark, whether the owner is a demo neighbor, the return date of a tool on loan | Family names, email addresses, who has a tool that is on loan and since when            |
| The two parties of a loan        | The other party's first name                                                                                                           | The other party's email address and family name                                         |
| Admin                            | Full names, all loans and listings, automation failures                                                                                | Email addresses, message recipients                                                     |
| n8n, loan event                  | The recipient's email address and first name, the tool name, the dates, the other party's first name, a random key                     | User IDs, the loan ID, family names, the description, the other party's contact details |
| n8n, overdue list                | The borrower's email address and first name, the tool name, the end date, the days overdue, the lender's first name, a random key      | User IDs, the loan ID, the start date, the lender's contact details                     |
| Convex, from an n8n error report | The n8n execution ID, the workflow name, the node name, and the error text. n8n replaces each email address in the text first.         | Execution data, recipients                                                              |

No query returns a member's stored email address to a browser, not even to
its owner or to an admin. A display name never comes from an email address.

## Design

The look comes from a workshop shadow board: a painted pegboard where every
tool has its place and a painted outline shows what is missing. On LendLoop a
tool that is free to borrow hangs as a paper tag on a yellow peg. A tool on
loan leaves its outline, with the date it is due back.

![The signed-in board: paper tags for tools that are free, and an outline for a tool that is on loan](docs/images/board.png)

![My requests: each loan shows its status, its dates, and what the automation sent](docs/images/requests.png)

![Incoming requests: the lender approves or declines, and marks a tool as returned](docs/images/incoming.png)

The design notes, with the palette, the typefaces, and the accessibility
decisions, are in [`docs/design.md`](docs/design.md).

## Deployment

A demonstration runs at <https://www.lendloop.app>.

| Part          | Where                                | State                                                                                                                                                                                               |
| ------------- | ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Next.js app   | Vercel                               | Each merge to `main` deploys. The build command builds the app and then pushes the Convex functions. A branch of a pull request, such as `fix/...` or `dependabot/...`, gets no preview deployment. |
| Convex        | A production deployment              | Live                                                                                                                                                                                                |
| Sign-in       | A Clerk production instance          | Live. Anyone can sign up.                                                                                                                                                                           |
| n8n and email | AWS: one EC2 instance and Amazon SES | Live at `n8n.lendloop.app`, and connected to Convex, since 2026-12-01. The CDK app in [`infra/`](infra) makes it, and [`docs/n8n-on-aws.md`](docs/n8n-on-aws.md) has the steps.                     |

The demonstration is open. A stranger can sign up and list a tool, and the
name of that tool then shows on the public page.

The [demo neighbors](#demo-neighbors) are on the board of the demonstration
since 2026-12-02. A visitor with one account sees a request, an approval, and
a return, with the emails. A person with access to the Convex deployment
removes them with `seed:clear`.

Before real neighbors use it, a deployment needs these changes, among others:

1. Remove the demo neighbors.
2. Handle bounces and complaints from Amazon SES.
3. Limit who can sign up.
4. Sync users from Clerk with a webhook, so that a profile change or an
   account deletion reaches Convex when the person does not open the app.
5. Rotate the shared secrets with an overlap window.
6. Send alerts for undeliverable notifications and failed workflow runs.
7. Add account deletion and data export for members.
8. Run the end-to-end tests in CI against a preview deployment, and make
   them one of the [checks on a pull request](#checks-on-a-pull-request).

[`docs/production.md`](docs/production.md) has the full list, in the order of
the work, with the reason for each item.

## Known limits

- **One loan at a time for each tool.** A lender cannot approve two loans for
  different dates in advance. This keeps availability a single fact and the
  public query a single index read.
- **Dates are calendar dates and "today" is the UTC date** on the server. The
  server accepts a start date one day before the UTC date, so a borrower west
  of UTC can still choose their own today. The page counts overdue days from
  the reader's own date. For some hours of each day, a reminder email
  therefore says one day more or one day less than the page.
- **The reminder run handles 100 overdue loans.** A second run on the same day
  handles the next 100, up to 500 a day.
- **A failed loan notification waits for an admin.** n8n tries the email
  three times. After that, nothing sends it again until an admin does.
- **Member lists are bounded.** "My requests" and "Incoming requests" each
  show the newest 30 open and 30 active loans, and the newest 15 returned, 10
  declined, and 10 cancelled ones.
- **Local n8n on Linux needs a different network setup.** See
  [`n8n/README.md`](n8n/README.md#if-your-setup-is-different).
- **The rate limit counts accounts, not people.** Sign-up is open, and each
  new account has its own allowance.
- **Names are filtered, not reviewed.** The filter refuses a link or an
  address, and a first name of more than three words. Apart from that, a tool
  name is free text that other members see.
- **A demo neighbor is a script.** It approves each request that it can
  approve, with no thought about who asks. It takes the tool back 10 minutes
  after that approval, whatever the dates of the loan are. It never asks to
  borrow.
- **A member can learn when an approved loan starts, if it has not started.**
  The server accepts a request for earlier dates and refuses a request for
  dates inside the loan. The board shows the return date only.

### Known issues in dependencies

| Issue                                                                                                                                                                                                           | Status                                             | Effect here                                                                                                                                                                                                                                                                              |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| n8n Schedule Trigger can fire twice in the hour that repeats when daylight saving time ends ([n8n #42070](https://github.com/n8n-io/n8n/issues/42070))                                                          | Closed as not planned                              | None. The reminder runs at 09:00, outside that hour, and a second run sends nothing, because Convex accepts no claim for a reminder that was sent.                                                                                                                                       |
| n8n 2.48 logs that the internal task runner mode is deprecated                                                                                                                                                  | Open upstream                                      | None today. Local development and the AWS deployment both use the internal runner. External runners are in the production notes.                                                                                                                                                         |
| `npm audit` reports a high advisory in `ws` ([GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr)). The `convex` package 1.51.1 pins the affected version.                                  | No Convex release with the fix on 2026-12-02       | None in the app. Only the Convex command-line tool loads `ws`, and it connects to your own Convex deployment. The browser uses its own WebSocket, and the Next.js server calls Convex over HTTP. `npm audit --omit=dev` still reports it, because `convex` is not a development package. |
| `npm audit` reports two moderate advisories in `minimatch` ([GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249), [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4)) | Waits for a release of `@convex-dev/eslint-plugin` | None in production. The affected copy comes in through the lint tooling only.                                                                                                                                                                                                            |
| Next.js warns that it has no fallback font metrics for Big Shoulders                                                                                                                                            | Cosmetic                                           | The headline can shift by a few pixels when the web font loads.                                                                                                                                                                                                                          |

## License

[MIT](LICENSE)
