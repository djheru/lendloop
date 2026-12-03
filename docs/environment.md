# Environment variables

No secret is in the repository. `.env.local` and `n8n/.env` are in
`.gitignore`. The two example files, [`.env.example`](../.env.example) and
[`n8n/.env.example`](../n8n/.env.example), document every variable that a
setup needs.

Three places hold settings, because three programs read them.

## `.env.local`: read by Next.js and by the command-line tools

| Variable                                          | Secret  | Set by               | Purpose                                                                          |
| ------------------------------------------------- | ------- | -------------------- | -------------------------------------------------------------------------------- |
| `CONVEX_DEPLOYMENT`                               | No      | `npx convex dev`     | Which deployment the Convex CLI uses                                             |
| `NEXT_PUBLIC_CONVEX_URL`                          | No      | `npx convex dev`     | Convex address for the browser                                                   |
| `NEXT_PUBLIC_CONVEX_SITE_URL`                     | No      | `npx convex dev`     | Address of the Convex HTTP actions                                               |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`               | No      | You or the Clerk CLI | Identifies the Clerk application                                                 |
| `CLERK_SECRET_KEY`                                | **Yes** | You or the Clerk CLI | Server-side Clerk calls. Also used by the setup script and the end-to-end tests. |
| `NEXT_PUBLIC_CLERK_SIGN_IN_URL`                   | No      | `.env.example`       | Path of the sign-in page                                                         |
| `NEXT_PUBLIC_CLERK_SIGN_UP_URL`                   | No      | `.env.example`       | Path of the sign-up page                                                         |
| `NEXT_PUBLIC_CLERK_SIGN_IN_FALLBACK_REDIRECT_URL` | No      | `.env.example`       | Where a person goes after sign-in                                                |
| `NEXT_PUBLIC_CLERK_SIGN_UP_FALLBACK_REDIRECT_URL` | No      | `.env.example`       | Where a person goes after sign-up                                                |
| `CLERK_AUTHORIZED_PARTIES`                        | No      | You, on a deployment | The origins that can use a session with this app. See below.                     |

### `CLERK_AUTHORIZED_PARTIES`

The app reads this variable in [`src/proxy.ts`](../src/proxy.ts) and gives the
list to Clerk. Clerk then refuses a session token that a page on another
origin asked for.

- Local development: leave it unset. Clerk then makes no such check.
- A deployment: set it to the origin of the site, for example
  `https://www.lendloop.app`. Separate several origins with commas.
- The value must be an origin: a scheme and a host, with no path and no final
  slash. With any other value, every request fails with status 500, and the
  server log names the value. A wrong origin would sign every member out, so
  the app does not guess.

After you set or change it, sign in on the deployment one time to confirm
that the board opens.

### Variables of the end-to-end tests

All are optional. Playwright reads them from the shell, or from `.env.local`,
which it loads first.

| Variable           | Default                 | Purpose                                                                                        |
| ------------------ | ----------------------- | ---------------------------------------------------------------------------------------------- |
| `E2E_APP_URL`      | `http://localhost:3000` | The app under test                                                                             |
| `E2E_N8N_URL`      | `http://localhost:5678` | n8n, for the automation tests                                                                  |
| `E2E_MAILPIT_URL`  | `http://localhost:8025` | Mailpit, for the automation tests                                                              |
| `E2E_ALLOW_REMOTE` | not set                 | `true` lets the tests run against an app or a Convex deployment that is not on this machine.   |
| `CI`               | not set                 | A CI system sets it. Playwright then refuses `test.only` and runs a failed test one more time. |

The tests make a test account an admin, so they refuse a target that is not
this machine. There are two checks, both in
[`e2e/support/target.ts`](../e2e/support/target.ts).

1. Before anything starts, `playwright.config.ts` refuses an app address or a
   Convex address that is not local. It also refuses a variable that sends
   the Convex CLI to another deployment: `CONVEX_DEPLOY_KEY`,
   `CONVEX_DEPLOYMENT_TOKEN`, `CONVEX_SELF_HOSTED_URL`, or
   `CONVEX_SELF_HOSTED_ADMIN_KEY`.
2. Before the first write through the Convex CLI, the tests ask the CLI
   which deployment it selects. They refuse a deployment that the app does
   not use. Those writes give the admin role and reset the rate limits. The
   sign-in before them creates the user rows through the app, which check 1
   has bound to this machine.

`E2E_ALLOW_REMOTE=true` turns off the "not local" part of both checks. It
does not turn off two rules: the CLI and the app must use the same
deployment, and the Clerk key must be a development key.

## Convex deployment: read by Convex functions

Convex functions do not read `.env.local`. The setup scripts set these
variables with `npx convex env set`. List the names with
`npx convex env list --names-only`. Without that option, the command prints
the values too, and two of them are secrets.

| Variable                  | Secret  | Set by                     | Purpose                                  |
| ------------------------- | ------- | -------------------------- | ---------------------------------------- |
| `CLERK_JWT_ISSUER_DOMAIN` | No      | `npm run setup:clerk`      | The only token issuer that Convex trusts |
| `N8N_WEBHOOK_URL`         | No      | `npm run setup:automation` | Where Convex sends loan events           |
| `LENDLOOP_WEBHOOK_SECRET` | **Yes** | `npm run setup:automation` | Convex signs webhooks to n8n with it     |
| `LENDLOOP_API_SECRET`     | **Yes** | `npm run setup:automation` | Convex verifies calls from n8n with it   |

If `N8N_WEBHOOK_URL` or `LENDLOOP_WEBHOOK_SECRET` is not set, Convex marks each
loan event as `undeliverable` at once, with that reason. The admin page shows
the newest 20 of them. No email is sent.

Both setup scripts are for a development setup. They print the Convex
deployment that they change, and they stop if the environment points
somewhere else: one of the four variables that send the Convex CLI to another
deployment (the list is above), a production deployment in
`CONVEX_DEPLOYMENT`, or a Clerk production key. In production,
`npm run connect` in `infra/` sets the three automation variables. It reads
`CONVEX_DEPLOY_KEY` from the shell. Keep that key out of every file. See
[`n8n-on-aws.md`](n8n-on-aws.md).

Convex sends a loan event to `N8N_WEBHOOK_URL` only if the address uses
`https://`, or if its host is local. It does not follow a redirect.

## `n8n/.env`: read by Docker Compose

| Variable                  | Secret  | Purpose                                                                                                          |
| ------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------- |
| `N8N_ENCRYPTION_KEY`      | **Yes** | Encrypts the credentials in the n8n database                                                                     |
| `LENDLOOP_WEBHOOK_SECRET` | **Yes** | n8n verifies webhooks from Convex with it. Same value as in Convex.                                              |
| `LENDLOOP_API_SECRET`     | **Yes** | n8n signs its calls into Convex with it. Same value as in Convex.                                                |
| `LENDLOOP_API_BASE_URL`   | No      | Convex HTTP actions address, as the n8n container reaches it                                                     |
| `LENDLOOP_APP_URL`        | No      | The link in the emails                                                                                           |
| `LENDLOOP_EMAIL_FROM`     | No      | The sender of the emails                                                                                         |
| `LENDLOOP_SMTP_HOST`      | No      | The SMTP server. The default points at Mailpit.                                                                  |
| `LENDLOOP_SMTP_PORT`      | No      | The SMTP port                                                                                                    |
| `LENDLOOP_SMTP_SECURE`    | No      | `true` for a TLS connection                                                                                      |
| `LENDLOOP_SMTP_USER`      | No      | SMTP user. Empty for Mailpit.                                                                                    |
| `LENDLOOP_SMTP_PASSWORD`  | **Yes** | SMTP password. Empty for Mailpit.                                                                                |
| `GENERIC_TIMEZONE`        | No      | Time zone of the daily reminder run at 09:00                                                                     |
| `TZ`                      | No      | Optional, and not in the example file. The time zone of the container. Default: the value of `GENERIC_TIMEZONE`. |

`npm run setup:automation` creates the file from the example. It makes the
three secrets and writes `LENDLOOP_API_BASE_URL` from `.env.local`. The other
values are the defaults of the example file, for Mailpit.

On AWS there is no `n8n/.env`. The instance reads the same values from
Secrets Manager and from the settings of the stack. See [`n8n-on-aws.md`](n8n-on-aws.md).
