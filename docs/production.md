# Production notes

A demonstration deployment runs at <https://www.lendloop.app>. This note says
what that deployment is, and then lists what changes before real neighbors use
it, in the order I would do the work. Each item has the reason, because the
reason decides the priority.

## What runs today

| Part             | Where                                                                 | State                                                                                                                              |
| ---------------- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Next.js app      | Vercel, on `www.lendloop.app`                                         | Live. Each push to `main` makes a new deployment.                                                                                  |
| Convex           | A Convex production deployment                                        | Live. The Vercel build pushes the functions before it builds the app.                                                              |
| Sign-in          | A Clerk production instance, on `clerk.lendloop.app`                  | Live. Sign-up is open to anyone.                                                                                                   |
| n8n and email    | AWS: one EC2 instance and Amazon SES, made by the CDK app in `infra/` | See [`n8n-on-aws.md`](n8n-on-aws.md). Until it is deployed, no email is sent, and Convex marks each loan event as `undeliverable`. |
| End-to-end tests | A developer's machine                                                 | The tests refuse this deployment: its address is not local, and its Clerk key is a production key.                                 |

The Vercel build command is `npx convex deploy --cmd 'npm run build'`. Keep
the Convex deploy key and the Clerk production keys in the Production
environment of the Vercel project only, and never in `.env.local`: the Convex
CLI reads a deploy key before every other setting.

Because sign-up is open and the public page shows tool names, a stranger can
put a tool name on the public page of the demonstration. The rate limit and
the listing cap bound how many. Section 5 has the fix for a real deployment.

## What the AWS stack already does

The CDK app in `infra/` puts these items of an earlier version of this list
into practice. [`n8n-on-aws.md`](n8n-on-aws.md) has the details.

- n8n is behind HTTPS. Only the webhook path is public. The editor is
  reachable through a Session Manager port forward, and through nothing else.
- The HMAC secrets and the SMTP password go to the init container only. The
  long-running n8n container holds the key of its database and no other secret.
- n8n does not save a successful execution, which would hold a recipient address.
- Both directions use HTTPS. Convex refuses to send a loan event over plain
  HTTP to a host that is not local, and it does not follow a redirect.
- Email goes through Amazon SES, with DKIM and SPF records for the domain.
- The secrets are in AWS Secrets Manager. One command writes a new pair of
  shared secrets to AWS and to Convex.
- The two setup scripts stop if the environment points at production.

## 1. Hosting and identity

| Change                                                              | Reason                                                                                                                                                                 |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Give `setup:clerk` a production mode: a flag that names the target. | The script stops if the environment points at production, so a person sets the Clerk JWT template and the issuer variable of production by hand in the two dashboards. |
| Set `CLERK_AUTHORIZED_PARTIES` on the deployment.                   | Clerk then refuses a session token that another origin asked for. The app supports the variable. See [`environment.md`](environment.md).                               |
| Wait for the CI checks before a production deployment.              | Vercel deploys a push to `main` at once. GitHub Actions runs the tests on the same push, and a red run does not stop the deployment.                                   |

## 2. Users and data

| Change                                                                                                  | Reason                                                                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Add a Clerk webhook, verified with its signature, for `user.updated` and `user.deleted`.                | Today the user row is refreshed at sign-in. A person who changes their email address keeps getting mail at the old one until they sign in again. A deleted Clerk account leaves its row and its listings. |
| Add account deletion: delete listings, close loans, remove the row, keep loan history without the name. | People have a right to leave. The read paths already handle a missing user row and show "A former member".                                                                                                |
| Add data export for a member.                                                                           | The same right, and it is one query.                                                                                                                                                                      |
| Give each neighborhood a time zone and compute "today" in it.                                           | The server uses UTC. A borrower in Seattle is overdue by the UTC date, eight hours before their own midnight. The one-day grace for start dates hides this for requests but not for reminders.            |
| Take scheduled backups, or stream changes out with Convex export.                                       | A lending history is small and precious.                                                                                                                                                                  |

## 3. n8n

| Change                                                                        | Reason                                                                                                                                         |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Run n8n in queue mode with Postgres and Redis, or use n8n Cloud.              | The Compose file runs one container with SQLite. That has no redundancy and loses executions that are in progress when it stops.               |
| Use external task runners.                                                    | n8n 2.x logs that the internal runner mode is deprecated. External runners also isolate the one workflow that has Code nodes.                  |
| Turn on single sign-on or two-factor sign-in for the n8n editor.              | The editor is not public: a person reaches it through Session Manager, with their AWS sign-in. The n8n account behind it has a password only.  |
| Add a second error channel: the error workflow also posts to an on-call tool. | Today a failure is visible on the admin page and in n8n. Nobody is paged. If Convex is the thing that is down, the report cannot reach Convex. |

## 4. Email

| Change                                                                                            | Reason                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ask AWS for production access to Amazon SES, and add a DMARC policy for the domain.               | A new AWS account sends to verified addresses only. The stack makes the DKIM and SPF records, and it makes a DMARC record only if the settings ask for one. |
| Handle bounces and complaints: a webhook from the provider marks the address and stops reminders. | A reminder to a dead address every day harms the sender reputation.                                                                                         |
| Add notification settings for each member, and an unsubscribe link in reminders.                  | A person must be able to turn reminders off. Loan decisions are transactional and stay on.                                                                  |

## 5. Security

| Change                                                                                                              | Reason                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Rotate the two HMAC secrets on a schedule. Let each receiver accept the old and the new secret for a short overlap. | `npm run connect` in `infra/` writes a new pair to both sides, a few seconds apart, and a webhook in that gap fails and is tried again. The signature header already has a version prefix (`v1=`), and the verify function is the one place to add a second key.               |
| Add a rate limit for each lender's inbox and for each network address.                                              | The rate limit counts what one account does: 10 requests or listings in one go, 20 more over a day. A person with many accounts gets that allowance many times. A count for each recipient stops the email and can also block honest requests, so it needs a product decision. |
| Add a content security policy for scripts.                                                                          | The app renders text that people typed. React escapes it, and a policy is the second layer. The other security headers are in `next.config.ts`. A script policy needs a nonce for each request from Clerk and Next.js, which turns off the prerendered pages.                  |
| Write an audit record for each admin action and each role change.                                                   | Today these are log lines. A table is searchable and can be shown to other admins.                                                                                                                                                                                             |
| Add a second way to grant the admin role, with two people.                                                          | `users:setRole` needs access to the deployment. That is right for one operator and too coarse for a team.                                                                                                                                                                      |
| Limit who can sign up, for example with an invitation from a neighbor or an allow list of the Clerk instance.       | Anyone on the internet can create an account today. A neighborhood board is for a neighborhood.                                                                                                                                                                                |
| Review names by hand, or show a member's name to others only after a first approved loan.                           | The server accepts a first name of three words at most, made of letters, and a tool name with no link and no address. A short misleading phrase can still pass as a name, and a tool name is free text. Both reach another member in an email subject.                         |
| Write the saved browser sessions of the end-to-end tests with a mode that only the owner can read.                  | `playwright/.clerk/` holds a signed-in session for each test account. The folder is in `.gitignore`. On a shared machine, another local user can read the files.                                                                                                               |

## 6. Scale

| Change                                                                                                                             | Reason                                                                                                                                                                |
| ---------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Paginate "My requests" and "Incoming requests".                                                                                    | They return a bounded number of loans for each status. A person with years of history cannot see the oldest ones.                                                     |
| Add a "more" marker to the overdue endpoint and loop in the workflow. Store the day of the last reminder on the loan and index it. | One run handles 100 loans and reads 500 at most, so 500 a day is the ceiling. With the day on the loan, the query skips reminded loans in the index, not in the loop. |
| Replace the per-row activity read on the loan lists with a field on the loan.                                                      | Each row reads its own activity. That is fine for dozens of loans and wasteful for hundreds.                                                                          |
| Add text search to the board with a Convex search index.                                                                           | The category filter is enough for a street, not for a town.                                                                                                           |
| Move the delivery retries to the Convex workpool component if the volume grows.                                                    | The outbox retries each message alone. A long n8n outage followed by recovery sends everything at once.                                                               |

## 7. Operations and delivery

| Change                                                                                                                                                                  | Reason                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stream Convex logs to a log service and alert on `undeliverable` notifications and on rows in `automationErrors`.                                                       | The admin page is pull. An alert is push.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Run the end-to-end tests in CI against a Convex preview deployment and a Clerk instance that only CI uses, with n8n and Mailpit as service containers on the CI runner. | CI runs the unit tests today, because they need no secrets. The end-to-end tests are the ones that prove the integration. The test setup makes a `+clerk_test` account an admin, and a Clerk development instance lets anyone sign in to such an address with a fixed code. So the deployment under test must hold no real data, and its Clerk instance must never be the one of a real deployment. The tests refuse an app, a Convex deployment, or a Convex CLI target that is not local unless `E2E_ALLOW_REMOTE=true`. They always refuse a Clerk production key, and the teardown takes the admin role away again. |
| Add a product path for "the tool came back damaged" or "it never came back".                                                                                            | The app has one happy ending. Real lending has disputes, and an admin needs more than "mark returned".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Remove `convex/seed.ts` from the production deployment, or guard it.                                                                                                    | It is internal and cannot be called from outside. It is still demo data that has no place in production.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

## What I would keep

- **Convex as the single owner of state and rules.** The claim-before-send
  protocol means n8n can be replaced, restarted, or run twice without a
  duplicate message.
- **The access builders and the access matrix test.** A new function cannot
  ship without a decision about who can call it.
- **The data-minimized payloads.** They are small on purpose. A new workflow
  should ask for a new field with a reason, not get the whole user.
