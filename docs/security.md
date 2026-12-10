# Security and data decisions

This file lists each security decision and each data decision, and says where
each rule stops. The README has the short version.

## Security decisions

### Authentication and authorization

- Convex functions enforce every rule. See [Access control](../README.md#access-control).
- Every public function declares the exact shape that it returns. Convex
  rejects a response with an extra field, so a later change cannot leak a
  field by accident. A test fails if a function has no such declaration.
- The Clerk token for Convex lives for 5 minutes. The token template adds
  five claims to the standard ones. Convex accepts tokens from one issuer and
  one audience only.
- No function that a browser can call creates a member without a token that
  states a verified email address. A token without that claim is refused.
  The internal seed functions add three demo neighbors, who cannot sign in.
  See [Demo neighbors](#demo-neighbors).
- Expected failures reach the client as a code and a message. On a production
  deployment, an unexpected error reaches the client with no detail. A
  development deployment sends the message of the error, for the developer.
- If `CLERK_AUTHORIZED_PARTIES` is set, Clerk refuses a session token that
  another origin asked for. The variable holds the list of origins. This
  guards the page gate in Next.js. The Convex checks do not depend on it. To
  set the variable on a deployment is a step in the
  [production notes](production.md).

### The integration

- Every request between Convex and n8n has an HMAC-SHA256 signature and a
  timestamp. The receiver rejects a request that is more than 5 minutes old.
- Inside those 5 minutes, a captured report that someone sends again changes
  nothing: Convex orders the reports of one notification by their signed
  timestamp and refuses one that is older than the last. The read endpoint
  has no such order, so a captured request for the overdue list works again
  until it is 5 minutes old. HTTPS is what stops the capture.
- Each direction has its own secret. A leak of one secret does not let anyone
  forge messages in the other direction.
- Both sides compute the signature over the raw bytes of the body and compare
  in constant time. Convex does this before it parses the body. n8n parses
  JSON before a workflow starts, so the workflow checks the raw bytes that n8n
  kept.
- The signature of a call into Convex covers the method and the path. A
  signature for the `GET` endpoint is not valid for a `POST` endpoint. The
  `GET` call itself makes the reminder records of the day, and changes
  nothing else.
- n8n cannot create a notification. Convex creates each one, with a random
  key. n8n can only claim it, and then report it as sent or failed. n8n cannot
  mark a message as sent that it did not claim, and it cannot claim a reminder
  for a loan that is not out.
- The HTTP API validates each body with a strict schema. An unknown field is
  an error. A body over 16 KiB is refused: by its declared size before Convex
  reads it, and by its real size after.

### Text from members

First names and tool names go into the emails that LendLoop sends to other
members, so the server limits what they can carry.

- A first name is letters, with spaces, periods, apostrophes, and hyphens
  between them. It has three words and 40 characters at most. A hyphen does
  not join two words into one.
- If the first name from Clerk does not pass, Convex takes the first word of
  the full name, with the same limits. If that does not pass either, the
  member is shown as "Neighbor". The sign-in still works.
- A tool name with a link or an email address is refused. A person's name
  with one is not used. The rule also reads a host name that is not in Latin
  letters, with the marks that many scripts put on a letter.
- n8n cuts each field to one line.

These rules remove links, and they remove a sentence from a first name. They
do not remove a message: a tool name is free text, and a phrase of three
words can pass as a first name.

### Limits

- A member can list 50 tools and have 20 open requests. A tool can have 20
  open requests. These caps bound the query for a member's own listings and
  the checks of a request.
- A rate limit counts what the caps cannot. A member can send 10 requests in
  one go and gets 20 more over a day, and the same for new listings. A member
  who asks and cancels in a loop cannot fill a lender's inbox. The count
  belongs to one account, so it does not stop a person with many accounts.
- Every list query returns a bounded number of rows. Most have a fixed
  limit. For the two paged queries, the server refuses a request for more
  than 100 rows, and it refuses a result of more than 200 rows.
- The second check exists because a caller can also name the end of a page.
  Convex then reads up to that point, whatever the page size says, and the
  live-update client needs this to split a page. The check comes after the
  read. Convex's own limit on what one query reads bounds that work.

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

### The browser and the test setup

- Every response has headers that forbid a frame on another site, stop the
  browser from guessing a content type, and keep the full address out of the
  referrer that other sites see. The live site also sends HSTS, which
  Vercel adds (checked on 2026-12-02).
- The end-to-end tests save a signed-in browser session for each test
  account in `playwright/.clerk/`. Only the owner can open that folder and
  read the files: the folder has mode 0700 and each file has mode 0600. Git
  ignores the folder.
- The end-to-end tests make a test account an admin, and their teardown
  takes the role away. A run that a person stops by hand skips the teardown.
  The account then stays an admin until the next run ends. Two checks keep
  all of that off a real deployment. Before anything starts, the tests refuse
  an app or a Convex deployment that is not on the same machine, and a Clerk
  production key. Before the first write through the Convex CLI, which gives
  the admin role, they ask the CLI which deployment it selects, and refuse
  one that the app does not use. An override exists for a deployment that
  holds no real data. It does not change the rule for the Clerk key.

### The repository

These rules are settings of the GitHub repository and files in
[`.github/`](../.github). They are on since 2026-12-03. The automatic merge
of a pull request from Dependabot came after that.

- `main` takes a change only through a pull request. A ruleset refuses a
  direct push, a force push, and the deletion of the branch. Nobody is on
  its bypass list, and that includes the owner. A merge to `main` is the
  only thing that deploys, so the ruleset is the gate before production.
- A pull request merges when four jobs pass on a branch that has the newest
  `main`: the unit tests with the format, lint, and type checks, a build of
  the app, the checks of `infra/`, and a review of the dependencies that the
  pull request changes. CodeQL must also have read the pull request, with no
  alert of high severity. Each open review thread must be resolved.
- No workflow uses a secret, and the token of each job of those checks can
  only read the repository. A pull request from a fork runs the same checks
  and can take nothing. A person approves each run for a contributor from
  outside.
- Two jobs have a token that can write. The first is `Dependabot
auto-merge`. It runs only for a pull request that Dependabot opened from a
  branch of this repository, so a fork cannot start it. It runs no code of
  the pull request: it reads the name of the branch and what Dependabot
  wrote in its commit message, and it takes its rule from `main`. With that
  token it turns the auto-merge of GitHub on or off for the pull request.
  The ruleset still decides when the merge happens.
- The second is the alarm job of `Production check`. Its token can write
  issues and nothing else, and the job runs no code of the repository. The
  job that reads the live site in a browser has a token that can only read.
- Each action in a workflow is pinned to a commit, because a tag can move to
  other code. The repository runs only actions that GitHub makes.
- Vercel deploys `main`, and no branch with a `/` in its name.
  [`vercel.json`](../vercel.json) sets that. Each branch of a pull request
  has such a name, so code that is not on `main` does not run the build
  command, and that command is what pushes the Convex functions.
- GitHub scans the repository for secrets of the formats that it knows, and
  refuses a push that contains one.
- Dependabot reports a known vulnerability in a package of either lockfile
  and opens a pull request with the fix. It also opens pull requests for
  new versions, on one day of the week for each part of the repository, and
  for no major version. A new version waits 7 days first, so a release that
  its authors take back does not arrive here.
- A pull request from Dependabot merges with no person only if the checks
  can judge the update: a patch version, or a minor version of a package
  that only the tooling uses or whose merge deploys nothing. A minor version
  of a package that runs in production waits for the owner, and so do a
  major version, a container image, and a pull request that holds a commit
  of a person. A fix for a known vulnerability waits too, because it did not
  wait the 7 days: the rule lets an update merge only if it is in a group of
  version updates, and such a fix comes with no group. The
  [README](../README.md#checks-on-a-pull-request) has the table, and
  [`scripts/support/auto-merge-policy.mts`](../scripts/support/auto-merge-policy.mts)
  has the rule, with tests.
- [`SECURITY.md`](../SECURITY.md) says how to report a vulnerability in
  private.

Where these rules stop:

- The end-to-end tests are not among the checks. They need Clerk keys and a
  Convex deployment.
- A pull request needs no approval from a second person, because one person
  maintains the project.
- An update that merges by itself reaches production with no person and with
  no end-to-end test. The checks built the app and ran the unit tests with
  it. A patch version can still change how a package works. The
  [check after a deployment](../README.md#the-check-after-a-deployment)
  reads the public pages of the live site in a browser and opens an issue if
  they fail. It comes after the deployment, and it does not sign in.
- The 7 days do not apply to a fix for a known vulnerability. So such a fix
  does not merge by itself, also when it is small. The owner merges it.
- After an automatic merge the checks do not run again on `main`. GitHub
  starts no workflow for an event that the token of a workflow caused. The
  checks ran on the pull request, on the same content: the ruleset takes a
  branch only if it has the newest `main`.
- A pull request that is behind `main` does not merge by itself, and
  Dependabot can leave it behind. The settings give one pull request a day
  that can merge by itself, so this is rare. The comment
  `@dependabot rebase` corrects it.
- Dependabot proposes no major version, so nothing in the repository says
  that one exists. `npm outdated` shows it.
- The owner can turn the ruleset off in the settings of the repository.
- The Vercel rule reads the name of the branch. A branch with no `/` in its
  name gets a preview build. The Convex deploy key is in the Production
  environment of Vercel only, so that build has no key.
- Dependabot does not update n8n. Both Compose files name the n8n image in
  one field that the services refer to, and Dependabot cannot write that
  line. [`n8n-on-aws.md`](n8n-on-aws.md#operate) says how to change it.
- A merge of an update for `infra/` or for the Compose file of the host
  changes nothing on AWS. That needs `npx cdk deploy`.

### Demo neighbors

The seed in [`convex/seed.ts`](../convex/seed.ts) puts three demo neighbors
and their tools on the board of a demonstration.

- Nobody can sign in as a demo neighbor. It has no Clerk account, and its
  identity names an issuer that no sign-in provider can have.
- LendLoop records no notification for a demo neighbor and sends it nothing.
  Its address uses the reserved `example.com` domain, where no mailbox exists.
  The rule is in each of the three places that pick a recipient: where a loan
  event is recorded, where its webhook is built, and where the list of
  overdue reminders is made.
- A demo neighbor answers a request by itself, because no person reads its
  requests. It answers after 30 seconds: it approves, or it declines if it
  cannot approve. It takes the tool back 10 minutes after an approval. Convex schedules these two steps. They use the
  same rules as a member's own approval, and they act only on a loan whose
  lender is a demo neighbor.
- The board tells a member that a lender is a demo neighbor, before the
  member asks.
- The seed functions are internal: only a person with access to the
  deployment can run them. `seed:clear` removes the demo neighbors and
  closes their loans.

### Not done here

A content security policy for scripts, a limit on who can sign up, and an
audit trail of admin actions are in the
[production notes](production.md).

## Data minimization decisions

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

More decisions:

- **A display name never comes from an email address.** A member with no
  name in Clerk is shown as "Neighbor". The part of an address before the at
  sign is most of the address.
- **Convex uses the stored email address for two things:** as the recipient
  of that person's own notifications, and as the name by which an operator
  command selects a member (`users:setRole`, `users:resetRateLimits`,
  `seed:overdueLoan`). No query returns it to a browser, not even to its
  owner or to an admin.
- **The outbox stores references, not messages.** A queued notification holds
  the IDs of the loan and the recipient. Convex builds the webhook body at
  send time, so no copy of an email address waits in a queue.
- **The goal is a response with no field that no screen shows.** A review
  found four such fields, for example the start date of another member's
  loan. They are gone. Five fields remain that no screen reads, and none is
  another person's data: `availability` of a listing, which says the same as
  the loan dates beside it, and the `_id`, `name`, `firstName`, and
  `trustedLender` of the caller's own row.
- **A member can find the start of an approved loan that has not started.**
  No response holds that date. But the server accepts a request for earlier
  dates and refuses a request for dates inside the loan.
- **The token template adds five claims:** the audience, the name, the given
  name, the email address, and whether the address is verified.
- **Automation records expire.** A daily job deletes notification records
  after 90 days and error records after 30 days. Local n8n deletes its
  execution data after 14 days, which is its default. n8n on AWS saves failed
  executions only, and deletes them after 7 days.
- **A deleted listing is deleted.** Loan history keeps the tool name and the
  ID of the deleted listing, and nothing else of it.
- **Emails are plain text:** a greeting, one to three short sentences, and a
  link to the app. They contain no tracking.
