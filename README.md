# LendLoop

**Borrow what you need. Lend what you don't.**

LendLoop is a tool-lending board for a neighborhood. Neighbors list the tools
they can lend, ask to borrow from each other, and get notifications and
overdue reminders from automated workflows.

![The public page: a green pegboard with the tagline and the tools that are free to borrow](docs/images/home.png)

| Part                   | Technology                                                    |
| ---------------------- | ------------------------------------------------------------- |
| Web app                | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4 |
| Sign-in                | Clerk                                                         |
| Data and backend logic | Convex                                                        |
| Workflow automation    | n8n, self-hosted with Docker                                  |
| Tests                  | Vitest with `convex-test` and Testing Library, Playwright     |

## Contents

- [Where each requirement is](#where-each-requirement-is)
- [Run it locally](#run-it-locally)
- [Environment variables](#environment-variables)
- [Tests](#tests)
- [Architecture](#architecture)
- [Explore the code as a map](#explore-the-code-as-a-map)
- [Access control](#access-control)
- [Automation with n8n](#automation-with-n8n)
- [Security decisions](#security-decisions)
- [Data minimization decisions](#data-minimization-decisions)
- [Design](#design)
- [Running this in production](#running-this-in-production)
- [Known limits](#known-limits)

## Where each requirement is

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

You need Node.js 22.12 or later and Docker. You do not need a Convex account
or a Clerk account: both tools can create a local or temporary setup.

Use two terminals. Terminal A keeps Convex running. Terminal B does the rest.

**1. Install the packages and create the settings file.**

```bash
npm install
cp .env.example .env.local
```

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

| Address                 | What                                                                                             |
| ----------------------- | ------------------------------------------------------------------------------------------------ |
| <http://localhost:3000> | LendLoop                                                                                         |
| <http://localhost:8025> | Mailpit: every email that n8n sends. No email leaves your machine.                               |
| <http://localhost:5678> | n8n. The first visit asks you to create the owner account. The workflows run before you do that. |

### Useful next steps

Put some tools on the board:

```bash
npx convex run seed:demo
```

Make yourself an admin. Sign in to the app first, then run:

```bash
npx convex run users:setRole '{"email":"you@example.com","role":"admin"}'
```

See an overdue reminder. The app refuses a loan with dates in the past, so
this command creates one for you. Then run the reminder workflow and look in
Mailpit and on **My requests**.

```bash
npx convex run seed:overdueLoan '{"borrowerEmail":"you@example.com"}'
docker compose exec -e N8N_RUNNERS_BROKER_PORT=5681 n8n \
  n8n execute --id=lendloop-overdue > /dev/null && echo "run ok"
```

The n8n operator notes are in [`n8n/README.md`](n8n/README.md): how to edit a
workflow, export it again without secrets, and read executions.

### If your setup is different

- **Convex cloud deployment.** n8n in Docker reaches Convex with no change.
  Convex in the cloud cannot reach `localhost:5678`. Give n8n a public URL
  with a tunnel, then run
  `npm run setup:automation -- --webhook-url=https://<your-tunnel>/webhook/lendloop/loan-events`.
- **Linux.** The local Convex backend listens on `127.0.0.1`. A container on
  Linux cannot reach that address through `host.docker.internal`. Use a Convex
  cloud deployment, or run the n8n container with host networking. This setup
  was verified on macOS with Docker Desktop only.

## Environment variables

No secret is in the repository. `.env.local` and `n8n/.env` are in
`.gitignore`. The two example files document every variable.

### `.env.local`: read by Next.js

| Variable                                                                                             | Secret  | Set by               | Purpose                                                                          |
| ---------------------------------------------------------------------------------------------------- | ------- | -------------------- | -------------------------------------------------------------------------------- |
| `CONVEX_DEPLOYMENT`                                                                                  | No      | `npx convex dev`     | Which deployment the Convex CLI uses                                             |
| `NEXT_PUBLIC_CONVEX_URL`                                                                             | No      | `npx convex dev`     | Convex address for the browser                                                   |
| `NEXT_PUBLIC_CONVEX_SITE_URL`                                                                        | No      | `npx convex dev`     | Address of the Convex HTTP actions                                               |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`                                                                  | No      | You or the Clerk CLI | Identifies the Clerk application                                                 |
| `CLERK_SECRET_KEY`                                                                                   | **Yes** | You or the Clerk CLI | Server-side Clerk calls. Also used by the setup script and the end-to-end tests. |
| `NEXT_PUBLIC_CLERK_SIGN_IN_URL`, `NEXT_PUBLIC_CLERK_SIGN_UP_URL`                                     | No      | `.env.example`       | Paths of the sign-in pages                                                       |
| `NEXT_PUBLIC_CLERK_SIGN_IN_FALLBACK_REDIRECT_URL`, `NEXT_PUBLIC_CLERK_SIGN_UP_FALLBACK_REDIRECT_URL` | No      | `.env.example`       | Where a person goes after sign-in                                                |

### Convex deployment: read by Convex functions

Convex functions do not read `.env.local`. The setup scripts set these with
`npx convex env set`. List the names with `npx convex env list`.

| Variable                  | Secret  | Set by                     | Purpose                                  |
| ------------------------- | ------- | -------------------------- | ---------------------------------------- |
| `CLERK_JWT_ISSUER_DOMAIN` | No      | `npm run setup:clerk`      | The only token issuer that Convex trusts |
| `N8N_WEBHOOK_URL`         | No      | `npm run setup:automation` | Where Convex sends loan events           |
| `LENDLOOP_WEBHOOK_SECRET` | **Yes** | `npm run setup:automation` | Convex signs webhooks to n8n with it     |
| `LENDLOOP_API_SECRET`     | **Yes** | `npm run setup:automation` | Convex verifies calls from n8n with it   |

### `n8n/.env`: read by Docker Compose

| Variable                                                                                 | Secret  | Purpose                                                             |
| ---------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------- |
| `N8N_ENCRYPTION_KEY`                                                                     | **Yes** | Encrypts the credentials in the n8n database                        |
| `LENDLOOP_WEBHOOK_SECRET`                                                                | **Yes** | n8n verifies webhooks from Convex with it. Same value as in Convex. |
| `LENDLOOP_API_SECRET`                                                                    | **Yes** | n8n signs its calls into Convex with it. Same value as in Convex.   |
| `LENDLOOP_API_BASE_URL`                                                                  | No      | Convex HTTP actions address, as the n8n container reaches it        |
| `LENDLOOP_APP_URL`                                                                       | No      | The link in the emails                                              |
| `LENDLOOP_EMAIL_FROM`                                                                    | No      | The sender of the emails                                            |
| `LENDLOOP_SMTP_HOST`, `LENDLOOP_SMTP_PORT`, `LENDLOOP_SMTP_SECURE`, `LENDLOOP_SMTP_USER` | No      | The SMTP server. The defaults point at Mailpit.                     |
| `LENDLOOP_SMTP_PASSWORD`                                                                 | **Yes** | SMTP password. Empty for Mailpit.                                   |
| `GENERIC_TIMEZONE`                                                                       | No      | Time zone of the daily reminder run at 09:00                        |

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

| Part     | Runs                                                          | With                                                           |
| -------- | ------------------------------------------------------------- | -------------------------------------------------------------- |
| `convex` | Every Convex function, HTTP action, and scheduled job         | `convex-test`, an in-memory Convex backend in the edge runtime |
| `shared` | Pure logic: dates, loan rules, the notification state machine | Node.js                                                        |
| `ui`     | Every React component in `src/components`                     | jsdom and Testing Library                                      |

Coverage is 100% of statements, branches, functions, and lines for
`convex/`, `shared/`, `src/lib/`, and `src/components/`. The build fails below
that. Pages and screens in `src/app/` only connect components to Convex
queries. The end-to-end tests cover them.

Two tests are worth a look:

- [`convex/access.test.ts`](convex/access.test.ts) reads the real Convex
  modules and finds every function that a browser can call. It fails if a
  function has no access rule in the test, if a function returns an undeclared
  shape, or if a non-admin function takes a user ID. Then it calls every
  function as a visitor, as a session without a user row, as a member, and as
  an admin.
- [`shared/notifications.test.ts`](shared/notifications.test.ts) checks every
  combination of state and report against the table in the contract.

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
  signs them in with one-time tokens. No password is stored.
- The automation tests need step 5. They are skipped, with a message, if n8n
  and Mailpit do not answer.
- The tests use your development data. They create tools with a unique code in
  the name and delete them at the end. Finished loans stay in the history.

| File                                               | Checks                                                                                                                                                  |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`e2e/public.spec.ts`](e2e/public.spec.ts)         | The public page, the redirect of signed-out visitors, and that the backend gives a visitor nothing but names and categories                             |
| [`e2e/lending.spec.ts`](e2e/lending.spec.ts)       | One tool through its whole life, with a lender and a borrower in two browsers                                                                           |
| [`e2e/roles.spec.ts`](e2e/roles.spec.ts)           | What a member and an admin can do. It also calls the backend directly with a member's real session token, the way an attacker with an account would.    |
| [`e2e/automation.spec.ts`](e2e/automation.spec.ts) | Real emails for a request and an approval, a forged webhook, a failed run that reaches the admin page, and a reminder that is sent one time on two runs |

### What was verified, and how

| Check                                                                         | Result                                                                                                          |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `npm test`                                                                    | All unit tests pass with 100% coverage                                                                          |
| `npm run test:e2e` with the Docker stack running                              | All end-to-end tests pass, the automation tests included                                                        |
| `npm run lint`, `npm run type-check`, `npm run format:check`, `npm run build` | Clean                                                                                                           |
| A new clone in an empty directory                                             | `npm ci`, lint, type-check, and `npm test` pass. Setup steps 1, 2, 4, and the script of step 5 work as written. |
| GitHub Actions on Linux                                                       | Format, lint, type-check, and `npm test` pass on every push                                                     |
| Secrets                                                                       | None of the real secret values is in any tracked file or in any commit                                          |

Three independent reviews read the code after the tests were green: one of
the Convex backend, one security audit of the integration, and one of the
frontend. They found no way around the access rules. Their other findings are
fixed, and each fix has a test. The limits that remain are in
[Known limits](#known-limits) and in the [production notes](docs/production.md).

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
pages and holds no data of its own. n8n holds no state either. It delivers
messages and asks Convex before each one.

### Repository layout

```text
convex/               The backend. Everything here runs inside Convex.
  functions.ts        The builders that state who can call a function
  schema.ts           Tables and indexes
  tools.ts loans.ts users.ts admin.ts   The public API, thin
  model/              Domain logic and access checks
  automation/         Outbox dispatcher, HTTP API for n8n, retention job
  lib/signature.ts    HMAC signing and verification
shared/               Pure TypeScript used by Convex and by the UI
src/app/              Next.js routes. (app)/ is the signed-in area.
src/components/       Presentational React components, each with tests
src/lib/              UI helpers: date text, loan presentation
n8n/                  Workflow JSON, init scripts, operator notes
e2e/                  Playwright tests
scripts/              Setup scripts for Clerk and for the automation
docs/                 The contract, design notes, production notes
.ua/                  A knowledge graph of this repository, made by a plugin
```

### Data model

| Table              | Holds                                     | Notes                                                                              |
| ------------------ | ----------------------------------------- | ---------------------------------------------------------------------------------- |
| `users`            | One row for each person who signed in     | Clerk owns the credentials. This table owns the role.                              |
| `tools`            | Listings                                  | `availability` and a copy of the active loan, so list queries need one read        |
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
  approved --> returned: lender marks returned
  declined --> [*]
  cancelled --> [*]
  returned --> [*]
```

A tool has one approved loan at most. From approval until the lender marks the
loan as returned, the tool is `on_loan` and its tag on the board is an
outline. Requests for later dates stay possible. When a lender approves a
request, open requests for overlapping dates are declined in the same
transaction.

Each transition is one Convex mutation, and a Convex mutation is a
serializable transaction. Two lenders' clicks, or one double click, cannot
both approve: one commits, and Convex reruns the other, which then fails with
a clear message.

"Overdue" is not a stored state. A loan is overdue if it is `approved` and its
end date is before today.

## Explore the code as a map

The folder [`.ua/`](.ua) holds a knowledge graph of this repository. The
[Understand-Anything](https://github.com/Egonex-AI/Understand-Anything) plugin
made it from the code, the documents, and the n8n workflows. A local web page
shows the graph. Each file is a node with a summary. Each link is a relation:
an import, a call, a test, or a document that describes the file.

![The graph viewer with the file dispatch.ts selected. The panel on the right shows the summary, the tags, and the functions of the file.](docs/images/knowledge-graph.png)

The graph also holds two kinds of link that no `import` statement shows:

- A screen calls a Convex function through the generated `api` object, for
  example `useMutation(api.loans.request)`.
- Convex and n8n call each other over signed HTTP.

### Open the viewer

The viewer runs on your machine and reads `.ua/knowledge-graph.json`. It calls
no language model and needs no API key. Run one of these commands in the
repository root.

| You have                                                                                     | Command                                                                                                          |
| -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Claude Code with the [plugin](https://github.com/Egonex-AI/Understand-Anything#-quick-start) | `/understand-dashboard`                                                                                          |
| Node.js only                                                                                 | `npx https://github.com/Egonex-AI/Understand-Anything/releases/download/v2.9.8/understand-anything-viewer.tgz .` |

The second command downloads the viewer from the release page of the plugin
and runs it.

The terminal prints an address of this form:
`http://127.0.0.1:5173/?token=...`. Open the full address. Without the token,
the page shows no data.

### Find your way

| To do this                            | Do this                                                                                                                             |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Learn the system in order             | Select **Start Tour** in the right panel. Each step explains one part, names its files, and names the test that proves the claim.   |
| Follow one loan event to n8n and back | Read the tour steps about the outbox, the dispatcher, the n8n workflow, and the callback routes.                                    |
| See what a layer holds                | Select a layer card, for example **Convex Automation Bridge**. Press `Esc` to go back.                                              |
| Read about one file                   | Select its node. The right panel shows the summary, the functions in the file, and each connection. **Open code** shows the source. |
| Find a file or a topic                | Type in the search box. It matches names, summaries, and tags.                                                                      |
| Find how two files connect            | Select **Path** in the top bar. It finds a path between two nodes.                                                                  |
| Show fewer nodes                      | Use the type buttons, for example **Code** and **Docs**, or select **Filter**.                                                      |
| Change the view                       | **Learn** shows the layers. **Overview** shows the whole graph. **Deep Dive** shows statistics by node type and by complexity.      |
| See the keyboard shortcuts            | Press `?`.                                                                                                                          |

### Keep the graph current

The graph describes one commit, and `.ua/meta.json` records which one. If
files changed after that commit, the viewer shows a warning at the top.

An update needs a language model. It runs on a developer machine, in Claude
Code with the plugin, and not in CI.

The plugin's auto-update is on in [`.ua/config.json`](.ua/config.json). The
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
[`CLAUDE.md`](CLAUDE.md) tells it to.

1. Run `npm run graph:finish`. It adds the links from each screen to the
   Convex functions it calls. The plugin cannot find those links, because
   `convex/_generated/` is not part of the analysis. It also records the
   analyzed commit in the graph file, where the viewer reads it.
2. Commit the changes in `.ua/` as a separate commit.

Three things to know:

- A language model wrote the summaries. If a summary and the code disagree,
  the code is correct.
- [`.ua/.understandignore`](.ua/.understandignore) lists what the analysis
  leaves out: generated Convex code, the lockfile, images, and every secret
  file.
- The first full analysis used about 2.6 million model tokens. An update costs
  less, because it analyzes only the changed files.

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
   forbids the raw `query`, `mutation`, and `action` builders in every other
   file, so a function cannot exist without a stated caller.
2. **The caller's identity comes from the verified token only.** No function
   takes a user ID to say who is calling.
3. **A role check is not an ownership check.** Each handler also loads the
   document and compares its owner with the caller. An admin is still not the
   lender: an admin cannot approve a request or edit another person's listing.
4. **A loan is private to its two parties.** A third member who guesses a loan
   ID gets `NOT_FOUND`, the same answer as for an ID that does not exist.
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
in the signed-in area calls Clerk's `auth.protect()`, and the app frame sends
a signed-out browser to the sign-in page.

## Automation with n8n

The full contract, with every field and status code, is in
[`docs/automation-contract.md`](docs/automation-contract.md).

### Workflow 1: request notification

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
  participant N as n8n, daily at 09:00
  participant CX as Convex
  participant M as Email

  N->>CX: GET overdue loans, HMAC signed
  CX-->>N: Loans that still need a reminder today
  loop each loan
    N->>CX: POST status "claimed"
    CX-->>N: accepted true, one time for each loan and day
    N->>M: Send reminder
    N->>CX: POST status "sent" or "failed"
  end
```

### Workflow 3: error handler

Both workflows name `LendLoop: error handler` as their error workflow. It
posts the failed execution to Convex, and the admin page lists it.

### Reliability

| Risk                                                      | What happens                                                                                                                                                                                   |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| n8n is down when a loan changes                           | Convex retries the webhook 5 times with backoff: 30 s, 2 min, 8 min, 32 min. Then the notification is `undeliverable` and the admin page shows it with the reason. An admin can send it again. |
| Convex sends the same event twice                         | n8n must claim each key before it sends. Convex accepts one claim. The second run sends nothing.                                                                                               |
| n8n retries a write-back                                  | The same report gets the same answer again, so a retry after a lost response still leads to one send. A report that is older than the last one is refused.                                     |
| The reminder workflow runs twice on one day               | Convex keeps one reminder for each loan and day, and it accepts one claim for it. The second run gets an empty list or a refused claim.                                                        |
| The email server fails                                    | The email node retries 3 times. Then n8n reports `failed`. A reminder is tried again on the next run. For a loan event, an admin can send it again.                                            |
| A Convex call from n8n fails                              | The HTTP node retries 3 times. Then the execution fails, the error workflow reports it, and the admin page shows it. In the reminder loop, one failing loan does not stop the others.          |
| n8n stops between the claim and the result                | The notification stays `claimed`. After 10 minutes the admin page shows it. The message may have gone out, so a person decides whether to send again.                                          |
| Convex loses the run that delivers a webhook              | Convex runs a scheduled action at most one time. A job every 15 minutes finds a loan event that has waited longer than any backoff and starts a new delivery.                                  |
| The tool comes back while the reminder run is in progress | Convex refuses the claim for a loan that is no longer out. No reminder goes to a person who returned the tool a minute ago.                                                                    |
| Convex is down too                                        | The error workflow fails as well. Both executions stay in the n8n execution list with the status Error.                                                                                        |

The design gives at-most-once delivery for each message, with every miss
visible. For a reminder to a neighbor, a duplicate is worse than a delay, and
the next day brings a new reminder anyway.

## Security decisions

### Authentication and authorization

- Convex functions enforce every rule. See [Access control](#access-control).
- Every public function declares the exact shape that it returns. Convex
  rejects a response with an extra field, so a later change cannot leak a
  field by accident. A test fails if a function has no such declaration.
- The Clerk token for Convex carries five claims and lives for 5 minutes.
  Convex accepts tokens from one issuer and one audience only.
- Convex creates a member only from a token that states a verified email
  address. A token without that claim is refused.
- Expected failures reach the client as a code and a message. Unexpected
  errors reach the client with no detail.

### The integration

- Every request between Convex and n8n has an HMAC-SHA256 signature and a
  timestamp. The receiver rejects a request that is more than 5 minutes old.
- Inside those 5 minutes, a captured report that someone sends again does
  nothing: Convex orders the reports of one notification by their signed
  timestamp and refuses one that is older than the last.
- Each direction has its own secret. A leak of one secret does not let anyone
  forge messages in the other direction.
- Both sides verify the signature over the raw bytes, before any parsing, and
  compare in constant time.
- The signature of a call into Convex covers the method and the path. A
  signature for the read endpoint cannot authorize a write.
- n8n cannot create a notification. Convex creates each one, with a random
  key, and n8n can only move it from claimed to sent or failed. n8n cannot
  mark a message as sent that it did not claim, and it cannot claim a reminder
  for a loan that is not out.
- Names from members cannot carry a message into an email. Convex accepts a
  person's name only if it is made of letters, and a tool name only if it
  contains no link and no address. n8n cuts each field to one line.
- The HTTP API validates each body with a strict schema. An unknown field is
  an error. A body over 16 KiB is refused, by its declared size before it is
  read.
- The end-to-end test setup refuses to create its admin test account on a
  host that is not local.

### Secrets

- Convex reads secrets from deployment variables. n8n reads them from
  encrypted credentials. Workflows cannot read environment variables: the n8n
  setting that blocks this stays on.
- No Code node in n8n sees a secret. The n8n Crypto node computes each HMAC
  from a credential.
- The exported workflow files refer to credentials by ID. The export script
  stops if a file contains a secret value.
- Both sides refuse a secret shorter than 32 characters. Convex closes the
  HTTP API with status 503 if the secret is missing.
- The setup scripts generate the secrets, never print them, and pass them to
  the Convex CLI on standard input, not on the command line.

### Limits

- A member can list 50 tools and have 20 open requests. A tool can have 20
  open requests. These caps bound abuse and keep every query bounded.
- All list queries use an index and return a bounded number of rows.

### Not done here

Rate limits for each member, a content security policy, and
an audit trail of admin actions are in the
[production notes](docs/production.md).

## Data minimization decisions

Each audience gets the fields that its task needs.

| Audience                         | Gets                                                                                                 | Does not get                                                                            |
| -------------------------------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Visitor, public page             | Tool name and category                                                                               | Owner, description, condition, IDs, tools on loan                                       |
| Member, the board                | Tool details, the owner's first name, the Trusted Lender mark, the return date of a tool on loan     | Family names, email addresses, who has a tool that is on loan and since when            |
| The two parties of a loan        | The other party's first name                                                                         | The other party's email address and family name                                         |
| Admin                            | Full names, all loans and listings, automation failures                                              | Email addresses, message recipients                                                     |
| n8n, loan event                  | The recipient's email address and first name, the tool name, the dates, the other party's first name | User IDs, the loan ID, family names, the description, the other party's contact details |
| n8n, overdue list                | The same, for the borrower only, with a random key                                                   | The loan ID, the lender's contact details                                               |
| Convex, from an n8n error report | Workflow name, node name, the error text with email addresses redacted                               | Execution data, recipients                                                              |

More decisions:

- **A display name never comes from an email address.** A member with no
  name in Clerk is shown as "Neighbor". The part of an address before the at
  sign is most of the address.
- **Convex stores the email address for one purpose:** as the recipient of
  that person's own notifications. No query returns it to a browser, not even
  to its owner or to an admin.
- **The outbox stores references, not messages.** A queued notification holds
  the IDs of the loan and the recipient. Convex builds the webhook body at
  send time, so no copy of an email address waits in a queue.
- **A response has no field that no screen shows.** A review found four such
  fields, for example the start date of another member's loan. They are gone.
- **The Clerk token carries five claims:** the audience, the name, the given
  name, the email address, and whether the address is verified.
- **Automation records expire.** A daily job deletes notification records
  after 90 days and error records after 30 days. n8n deletes its execution
  data after 14 days.
- **A deleted listing is deleted.** Loan history keeps the tool name and
  nothing else of the listing.
- **Emails are plain text** with one sentence, the dates, and a link to the
  app. They contain no tracking.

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

## Running this in production

The short list. [`docs/production.md`](docs/production.md) has the reasons.

1. Use a Convex production deployment and a Clerk production instance.
2. Sync users from Clerk with a webhook, so that a profile change or an
   account deletion reaches Convex without a sign-in.
3. Run n8n in queue mode with Postgres, external task runners, HTTPS, and
   single sign-on for the editor. Or use n8n Cloud.
4. Send email through a provider with SPF, DKIM, and bounce handling.
5. Keep secrets in a secret manager and rotate them with an overlap window.
6. Add a rate limit for each member to the mutations.
7. Send alerts for undeliverable notifications and failed workflow runs.
8. Give each neighborhood a time zone.
9. Add account deletion and data export for members.
10. Run the end-to-end tests in CI against a preview deployment.

## Known limits

- **One loan at a time for each tool.** A lender cannot approve two loans for
  different dates in advance. This keeps availability a single fact and the
  public query a single index read.
- **Dates are calendar dates and "today" is the UTC date** on the server. The
  server accepts a start date one day before the UTC date, so a borrower west
  of UTC can still choose their own today.
- **The reminder run handles 100 overdue loans.** A second run on the same day
  handles the next 100, up to 500 a day.
- **A failed loan notification waits for an admin.** n8n retries the email
  three times. After that, nothing sends it again until an admin does.
- **Member lists are bounded.** "My requests" shows the newest 30 open, 30
  active, and 35 finished loans.
- **Local n8n on Linux needs a different network setup.** See
  [If your setup is different](#if-your-setup-is-different).

### Known issues in dependencies

| Issue                                                                                                                                                              | Status                    | Effect here                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| n8n Schedule Trigger can fire twice in the hour that repeats when daylight saving time ends ([n8n #42070](https://github.com/n8n-io/n8n/issues/42070), 2 comments) | Closed as not planned     | None. The reminder runs at 09:00, outside that hour, and a second run sends nothing because Convex accepts one claim for each loan and day. |
| n8n 2.48 logs that the internal task runner mode is deprecated                                                                                                     | Open upstream             | None in development. Production uses external runners. See the production notes.                                                            |
| `npm audit` reports a moderate advisory in `minimatch` ([GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249))                                  | No fix available upstream | None in production. It comes in through the lint tooling only. `npm audit --omit=dev` reports nothing.                                      |
| Next.js warns that it has no fallback font metrics for Big Shoulders                                                                                               | Cosmetic                  | The headline can shift by a few pixels when the web font loads.                                                                             |
