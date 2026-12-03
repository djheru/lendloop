# Security policy

LendLoop is a demonstration project that one person maintains. This file says
how to report a vulnerability and what happens then.

## Report a vulnerability

Do not open a public issue for a vulnerability. Report it in private: open the
**Security** tab of this repository and select **Report a vulnerability**, or
use <https://github.com/djheru/lendloop/security/advisories/new>.

Write what you found, where it is, and how to show it. A short list of steps
is the most useful part.

## What to expect

I read every report. I give no time limit, because one person maintains this
project. If the report is correct, I fix the code, add a test that fails
without the fix, and name you in the advisory if you want that.

## Scope

- The code of this repository: the Next.js app, the Convex functions, the n8n
  workflows, and the AWS CDK app in `infra/`.
- The demonstration at <https://www.lendloop.app>.

On the demonstration, use your own account. Do not read or change the data of
another person, do not send email to an address that is not yours, and do not
test with load.

## What is known

[`docs/security.md`](docs/security.md) lists each security decision and says
where it stops. The [production notes](docs/production.md) list what a real
deployment still needs, for example a limit on who can sign up and a content
security policy for scripts. A report about one of those items is welcome if
it shows more than the documents say.
