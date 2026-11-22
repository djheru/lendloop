# What I would change to run this in production

The repository is a complete local system. This note lists what changes
before real neighbors use it, in the order I would do the work. Each item has
the reason, because the reason decides the priority.

## 1. Hosting and identity

| Change                                                                          | Reason                                                                                                                                                                    |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Use a Convex production deployment. Deploy with `npx convex deploy` from CI.    | The local backend is a development tool. A cloud deployment has backups, a public HTTPS address for the n8n callbacks, and separate environment variables for each stage. |
| Use a Clerk production instance on your own domain.                             | The temporary keys from `clerk init --accountless` are for development. A production instance has its own user pool, real email delivery, and bot protection.             |
| Keep `npm run setup:clerk` in the deploy steps, with the production secret key. | The JWT template is configuration. A script keeps the two environments the same.                                                                                          |
| Deploy the Next.js app to a host that supports streaming, for example Vercel.   | The pages use partial prerendering: a static shell and streamed content.                                                                                                  |

## 2. Users and data

| Change                                                                                                  | Reason                                                                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Add a Clerk webhook, verified with its signature, for `user.updated` and `user.deleted`.                | Today the user row is refreshed at sign-in. A person who changes their email address keeps getting mail at the old one until they sign in again. A deleted Clerk account leaves its row and its listings. |
| Add account deletion: delete listings, close loans, remove the row, keep loan history without the name. | People have a right to leave. The read paths already handle a missing user row and show "A former member".                                                                                                |
| Add data export for a member.                                                                           | The same right, and it is one query.                                                                                                                                                                      |
| Give each neighborhood a time zone and compute "today" in it.                                           | The server uses UTC. A borrower in Seattle is overdue by the UTC date, eight hours before their own midnight. The one-day grace for start dates hides this for requests but not for reminders.            |
| Take scheduled backups, or stream changes out with Convex export.                                       | A lending history is small and precious.                                                                                                                                                                  |

## 3. n8n

| Change                                                                                                                   | Reason                                                                                                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Run n8n in queue mode with Postgres and Redis, or use n8n Cloud.                                                         | The Compose file runs one container with SQLite. That has no redundancy and loses executions that are in progress when it stops.                                                 |
| Use external task runners.                                                                                               | n8n 2.x logs that the internal runner mode is deprecated. External runners also isolate the one workflow that has Code nodes.                                                    |
| Put n8n behind HTTPS, create the owner account at once, and turn on single sign-on or two-factor sign-in for the editor. | Until the owner account exists, anyone who reaches the port can claim the instance. The Compose file binds the port to `127.0.0.1` for that reason.                              |
| Expose only the webhook path to the internet. Keep the editor on a private network.                                      | Convex needs one URL. Nothing else needs to be public.                                                                                                                           |
| Give the secrets to `n8n-init` only, not to the long-running `n8n` container.                                            | Workflows cannot read the environment, but `docker inspect` can. After the init step the secrets are in encrypted credentials and the container needs only `N8N_ENCRYPTION_KEY`. |
| Set `saveDataSuccessExecution` to `none`.                                                                                | Successful executions contain recipient addresses. In development that helps debugging. In production it is data at rest with no purpose.                                        |
| Add a second error channel: the error workflow also posts to an on-call tool.                                            | Today a failure is visible on the admin page and in n8n. Nobody is paged. If Convex is the thing that is down, the report cannot reach Convex.                                   |

## 4. Email

| Change                                                                                            | Reason                                                                                     |
| ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Send through a transactional email provider with SPF, DKIM, and DMARC on your domain.             | Mailpit is a sink. Real delivery needs a reputation.                                       |
| Handle bounces and complaints: a webhook from the provider marks the address and stops reminders. | A reminder to a dead address every day harms the sender reputation.                        |
| Add notification settings for each member, and an unsubscribe link in reminders.                  | A person must be able to turn reminders off. Loan decisions are transactional and stay on. |

## 5. Security

| Change                                                                                                              | Reason                                                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rotate the two HMAC secrets on a schedule. Let each receiver accept the old and the new secret for a short overlap. | Today a rotation needs both sides to change at the same moment. The signature header already has a version prefix (`v1=`), and the verify function is the one place to add a second key. |
| Keep secrets in a secret manager and inject them at deploy time.                                                    | `n8n/.env` is a file on a disk.                                                                                                                                                          |
| Add a rate limit for each member to the mutations, with the Convex rate limiter component.                          | The fixed caps (50 listings, 20 open requests) bound the damage. They do not stop a script that creates and deletes in a loop.                                                           |
| Add a content security policy and the other security headers in `next.config.ts`.                                   | The app renders text that people typed. React escapes it, and a policy is the second layer. Clerk and Convex need specific `connect-src` and `script-src` entries.                       |
| Write an audit record for each admin action and each role change.                                                   | Today these are log lines. A table is searchable and can be shown to other admins.                                                                                                       |
| Add a second way to grant the admin role, with two people.                                                          | `users:setRole` needs access to the deployment. That is right for one operator and too coarse for a team.                                                                                |
| Limit who can sign up, for example with an invitation from a neighbor or an allow list of the Clerk instance.       | Anyone on the internet can create an account today. A neighborhood board is for a neighborhood.                                                                                          |

## 6. Scale

| Change                                                                          | Reason                                                                                                            |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Paginate "My requests" and "Incoming requests".                                 | They return a bounded number of loans for each status. A person with years of history cannot see the oldest ones. |
| Add a "more" marker to the overdue endpoint and loop in the workflow.           | One run handles 100 loans. More than that needs a second run today.                                               |
| Replace the per-row activity read on the loan lists with a field on the loan.   | Each row reads its own activity. That is fine for dozens of loans and wasteful for hundreds.                      |
| Add text search to the board with a Convex search index.                        | The category filter is enough for a street, not for a town.                                                       |
| Move the delivery retries to the Convex workpool component if the volume grows. | The outbox retries each message alone. A long n8n outage followed by recovery sends everything at once.           |

## 7. Operations and delivery

| Change                                                                                                                                           | Reason                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| Stream Convex logs to a log service and alert on `undeliverable` notifications and on rows in `automationErrors`.                                | The admin page is pull. An alert is push.                                                                                 |
| Run the end-to-end tests in CI against a Convex preview deployment and a Clerk development instance, with n8n and Mailpit as service containers. | CI runs the unit tests today, because they need no secrets. The end-to-end tests are the ones that prove the integration. |
| Add a product path for "the tool came back damaged" or "it never came back".                                                                     | The app has one happy ending. Real lending has disputes, and an admin needs more than "mark returned".                    |
| Remove `convex/seed.ts` from the production deployment, or guard it.                                                                             | It is internal and cannot be called from outside. It is still demo data that has no place in production.                  |

## What I would keep

- **Convex as the single owner of state and rules.** The claim-before-send
  protocol means n8n can be replaced, restarted, or run twice without a
  duplicate message.
- **The access builders and the access matrix test.** A new function cannot
  ship without a decision about who can call it.
- **The data-minimized payloads.** They are small on purpose. A new workflow
  should ask for a new field with a reason, not get the whole user.
