# Automation contract: Convex and n8n

This document is the single source of truth for the integration between the
Convex backend and the n8n workflows. The Convex code in `convex/automation/`
and `convex/http.ts` implements one side. The workflows in `n8n/workflows/`
implement the other side. Change this file first, then change both sides.

## Roles

| System | Owns                                                    |
| ------ | ------------------------------------------------------- |
| Convex | All state. Loans, the notification ledger, idempotency. |
| n8n    | Delivery to a person, schedules, retries of delivery.   |

n8n keeps no record that a decision depends on. Convex decides whether a
message may be sent. n8n asks first (`claimed`), sends, and then reports the
result.

Convex creates every notification and gives it a random `key`. n8n cannot
create one. A report for a key that Convex did not issue gets `404`.

## Secrets

Two different secrets, one for each direction. A leak of one secret does not
let an attacker forge messages in the other direction.

A leak of the webhook secret is still serious inside its own direction. A
person who has it, and who also learns the key of a notification that is on
its way, can make n8n send their own text for that key. A key is random and
appears only in the traffic between the two systems, so use HTTPS between
them outside a single machine.

| Name                      | Signed by | Verified by |
| ------------------------- | --------- | ----------- |
| `LENDLOOP_WEBHOOK_SECRET` | Convex    | n8n         |
| `LENDLOOP_API_SECRET`     | n8n       | Convex      |

Where each secret lives:

- Convex: a deployment environment variable.
- n8n: an encrypted n8n credential of the type `crypto`. The init step creates
  it from `n8n/.env`. Workflows cannot read environment variables, and no Code
  node sees a secret: the Crypto node computes each HMAC from the credential.

No secret is in the source code or in an exported workflow file. Both sides
refuse a secret shorter than 32 characters.

## Signature scheme

Every request in both directions carries these headers:

| Header                 | Value                                           |
| ---------------------- | ----------------------------------------------- |
| `x-lendloop-timestamp` | Unix time in milliseconds, as a decimal string  |
| `x-lendloop-signature` | `v1=` followed by the lowercase hex HMAC-SHA256 |

The receiver must:

1. Reject a request whose timestamp is more than 300 seconds from its own clock.
2. Compute the HMAC over the signed string with the secret for that direction.
3. Compare the two signatures in constant time.
4. Verify the signature against the raw request bytes, and use no field of
   the body before that check. Convex checks before it parses the body. n8n
   parses a JSON body before a workflow starts, so the workflow checks the raw
   bytes that n8n kept.

Signed string, Convex to n8n:

```text
{timestamp}.{rawBody}
```

Signed string, n8n to Convex:

```text
{timestamp}.{METHOD}.{path}.{rawBody}
```

- `METHOD` is upper case, for example `GET`.
- `path` is the URL path with the leading slash and without a query string.
- `rawBody` is the exact request body. It is the empty string for a `GET`.

The method and the path are part of the signed string for calls into Convex
because several endpoints share one secret. A signature captured from the
`GET` endpoint cannot authorize a `POST`.

## Convex to n8n: loan event webhook

Convex sends one request for each loan event that a person must hear about.

```text
POST {N8N_WEBHOOK_URL}
content-type: application/json
x-lendloop-timestamp: 1795370651420
x-lendloop-signature: v1=5f1c...
```

```json
{
  "key": "0b9f6c0e-6f6b-4f0e-9a43-2f1f6f3f8c11",
  "type": "loan.requested",
  "occurredAt": "2026-11-22T18:04:11.000Z",
  "recipient": { "email": "ada@example.com", "firstName": "Ada" },
  "loan": {
    "toolName": "Cordless drill",
    "startDate": "2026-12-01",
    "endDate": "2026-12-03",
    "counterpartFirstName": "Sam"
  }
}
```

| Field                       | Meaning                                                                                       |
| --------------------------- | --------------------------------------------------------------------------------------------- |
| `key`                       | Idempotency key of this notification. Random. It says nothing about the loan or the people.   |
| `type`                      | One of `loan.requested`, `loan.approved`, `loan.declined`, `loan.cancelled`, `loan.returned`. |
| `recipient`                 | The one person who receives this message.                                                     |
| `loan.counterpartFirstName` | First name of the other party. The lender for a borrower, the borrower for a lender.          |

Who receives which event:

| `type`           | Recipient | Message                                                 |
| ---------------- | --------- | ------------------------------------------------------- |
| `loan.requested` | Lender    | The counterpart asked to borrow the tool for the dates. |
| `loan.approved`  | Borrower  | The lender approved the request.                        |
| `loan.declined`  | Borrower  | The lender declined the request.                        |
| `loan.cancelled` | Lender    | The borrower cancelled the request.                     |
| `loan.returned`  | Borrower  | The lender marked the tool as returned.                 |

One recipient gets no event: a demo neighbor of the seed. It has no mailbox,
so Convex records no notification for it and sends nothing to n8n. For the
same reason, a loan whose borrower is a demo neighbor is never in the list of
overdue loans. See `convex/model/demoNeighbors.ts`.

The payload has no user IDs, no loan ID, no family names, no tool description,
and no contact details of the counterpart.

The first names and the tool name come from members. Convex accepts a first
name only if it is letters, with spaces, periods, apostrophes, and hyphens
inside, has three words at most, and has no link and no address in it. It
accepts a tool name only if it has no link and no address in it. n8n cuts each
field to one line of 120 characters. Treat these fields as text from a
stranger anyway: never build a URL, a header, or HTML from them.

n8n answers, and Convex reacts:

| Status                                     | When                                                                                                            | Convex                                              |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `2xx`                                      | The signature is valid and n8n accepted the event.                                                              | Marks the notification `dispatched`.                |
| `401`                                      | The signature or the timestamp is not valid. The workflow gives the same answer for a body of more than 64 KiB. | Retries. A clock that was wrong can be right later. |
| `400`, `413`, `422`                        | The request itself is wrong: not JSON, outside this contract, or larger than the 1 MiB that n8n reads.          | Does not retry. The same bytes cannot succeed.      |
| A redirect                                 | n8n or a proxy in front of it points at another address.                                                        | Does not retry. Convex does not follow a redirect.  |
| Any other status, a timeout, no connection | n8n restarts, or the workflow is not published yet.                                                             | Retries.                                            |

Convex retries with exponential backoff (30 s, 2 min, 8 min, 32 min), at most
5 attempts. After the last attempt, or after an answer that Convex does not
retry, the notification becomes `undeliverable` and an admin sees it in the
app with the reason. Convex can send the same `key` more than one time. The
`claimed` step below makes that safe.

Convex also gives up at once, and sends no request, in three cases:
`N8N_WEBHOOK_URL` or `LENDLOOP_WEBHOOK_SECRET` is not set or the secret is too
short, the address uses plain HTTP to a host that is not local, or the loan or
the recipient no longer exists.

## n8n to Convex: HTTP API

Base URL: the Convex site URL, for example `http://127.0.0.1:3211` in local
development or `https://<deployment>.convex.site` in the cloud. n8n in Docker
reaches the local one as `http://host.docker.internal:3211`.

Common responses:

| Status | Body                                         | Meaning                                                                                                               |
| ------ | -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `400`  | `{"error":"invalid_request","issues":[...]}` | The body failed validation.                                                                                           |
| `401`  | `{"error":"invalid_signature"}`              | Missing, stale, or wrong signature.                                                                                   |
| `404`  | `{"error":"unknown_key"}`                    | Convex did not issue this key.                                                                                        |
| `413`  | `{"error":"payload_too_large"}`              | The body is larger than 16 KiB.                                                                                       |
| `503`  | `{"error":"automation_not_configured"}`      | `LENDLOOP_API_SECRET` is not set on the Convex deployment, or it is shorter than 32 characters. The API stays closed. |

Each `issues` entry has a `path` and a `message`. For a `status` that is not
in the list, the entry is
`{"path":"status","message":"Invalid option: expected one of \"claimed\"|\"sent\"|\"failed\""}`.
The `401` body gives no reason on purpose. Convex logs the reason.

### `GET /automation/v1/overdue-loans`

Returns the approved loans whose end date is before today (UTC) and that still
need a reminder today, the most overdue first.

```json
{
  "asOf": "2026-11-22",
  "loans": [
    {
      "key": "7c1d2a90-41c4-4c0b-8a55-0d3f6f1b2e9a",
      "recipient": { "email": "sam@example.com", "firstName": "Sam" },
      "loan": {
        "toolName": "Cordless drill",
        "endDate": "2026-11-19",
        "daysOverdue": 3,
        "counterpartFirstName": "Ada"
      }
    }
  ]
}
```

- `key` is the key of today's reminder for that loan. It is random, like the
  key of a loan event. The answer has no loan ID and no user ID.
- For each loan in the answer, Convex has a reminder in its ledger: one for
  each loan and day. The first call of the day creates it as `queued`. A later
  call returns the same key. The call is safe to repeat.
- A loan whose reminder for today is `claimed` or `sent` is not in the answer.
  A loan whose reminder is `queued` or `failed` is.
- The answer has at most 100 loans and no "more" marker. With more than 100
  overdue loans, run the workflow again: the loans that were reminded are no
  longer in the answer. One call reads at most 500 overdue loans, so the
  design covers 500 reminders a day.

### `POST /automation/v1/notifications`

Reports the delivery state of one notification. n8n uses it for loan events
and for overdue reminders.

```json
{ "key": "7c1d2a90-41c4-4c0b-8a55-0d3f6f1b2e9a", "status": "claimed" }
```

```json
{ "key": "7c1d2a90-41c4-4c0b-8a55-0d3f6f1b2e9a", "status": "failed", "error": "SMTP timeout" }
```

| Field    | Rule                                                                                   |
| -------- | -------------------------------------------------------------------------------------- |
| `key`    | Required. At most 200 characters. The `key` from the webhook or from the overdue list. |
| `status` | Required. `claimed`, `sent`, or `failed`.                                              |
| `error`  | Optional. Short text, at most 300 characters. Convex stores it for admins.             |

The body has no other field. An unknown field is an error.

Response, status `200`:

```json
{ "accepted": true, "status": "claimed" }
```

`accepted` is `true` if this report changed the state, or if it repeats the
report that did. `status` is the state after the call.

| Current state                    | Report             | Result    | `accepted` |
| -------------------------------- | ------------------ | --------- | ---------- |
| `queued`, `dispatched`, `failed` | `claimed`          | `claimed` | `true`     |
| `claimed`                        | `sent`             | `sent`    | `true`     |
| `claimed`                        | `failed`           | `failed`  | `true`     |
| `claimed`                        | `claimed`          | No change | `false`    |
| `queued`, `dispatched`, `failed` | `sent` or `failed` | No change | `false`    |
| `sent`, `undeliverable`          | any                | No change | `false`    |

Two more rules:

- **A reminder can be claimed only while the loan is still out.** If the
  lender marked the loan as returned after n8n fetched the list, the claim is
  refused and n8n sends nothing.
- **The signed timestamp orders the reports of one key.** Convex keeps the
  timestamp of the last report that changed a notification.
  - The same report with the same timestamp gets the same answer again. An
    HTTP retry after a lost response never turns an accepted claim into a
    refusal.
  - A report with an older timestamp is refused, and so is a report with the
    same timestamp and another status. A captured request that someone sends
    again later does nothing, and neither does a late retry from a run that a
    newer run replaced.

Rules for n8n:

1. Build the timestamp and the body one time for each report. Send the same
   bytes on every retry of that report.
2. Report `claimed` before it sends anything.
3. Send only if `accepted` is `true`.
4. Report `sent` or `failed` after the send.

These rules give at-most-once delivery for each key. A retry of any call is
safe. A second run of a workflow on the same day sends nothing twice.

What happens when a step does not finish:

| Notification stays   | Meaning                                              | Recovery                                                                                                    |
| -------------------- | ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `queued`, loan event | The run that delivers the webhook was lost.          | Automatic. Every 15 minutes Convex starts a new delivery for an event that has waited more than 45 minutes. |
| `queued`, reminder   | n8n fetched the list and never claimed the reminder. | None needed. The next run on that day gets the same key.                                                    |
| `dispatched`         | n8n accepted the webhook and never claimed it.       | The admin page shows it after 10 minutes. An admin can send it again.                                       |
| `claimed`            | n8n claimed it and never reported a result.          | The same. The message may have gone out, so the admin decides.                                              |
| `failed`, loan event | n8n could not send the email after its own retries.  | An admin can send it again.                                                                                 |
| `failed`, reminder   | The same.                                            | The next reminder run on that day claims it again without help.                                             |
| `undeliverable`      | Convex could not deliver the webhook, see above.     | An admin can send it again.                                                                                 |

"Try again" for a loan event sets the notification back to `queued`. Convex
then sends the webhook again with the same `key`. Convex checks the rules for
"Try again" on the server: 10 minutes must have passed for `dispatched` and
`claimed`, and a reminder must be from today.

### `POST /automation/v1/errors`

The n8n error workflow reports a failed execution.

```json
{
  "executionId": "151",
  "workflowName": "LendLoop: loan notifications",
  "nodeName": "Report claimed to Convex",
  "message": "The resource you are requesting could not be found - unknown_key"
}
```

| Field          | Rule                                                                                                                                                                                                                                  |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `executionId`  | Required. At most 100 characters. Convex uses it to drop duplicates. An error with no execution, such as a trigger that fails to activate, has none. n8n then sends `error-handler-` and the ID of the error handler's own execution. |
| `workflowName` | Required. At most 120 characters.                                                                                                                                                                                                     |
| `nodeName`     | Optional. 1 to 120 characters.                                                                                                                                                                                                        |
| `message`      | Required. At most 5,000 characters. Convex keeps the first 500. The n8n error workflow sends 500 at most.                                                                                                                             |

Response, status `200`: `{"recorded": true}`, or `{"recorded": false}` for a
duplicate `executionId`.

Do not put recipient data in `message`. The n8n error workflow replaces every
email address in the error text with `[redacted]`.

A failed email send is not in this list of errors. The send node passes its
error to the workflow, which reports `failed` for the notification.

## Failure modes

The design gives at-most-once delivery for each message, with every miss
visible. For a reminder to a neighbor, a duplicate is worse than a delay, and
the next day brings a new reminder anyway.

| Risk                                                      | What happens                                                                                                                                                                                                        |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| n8n is down when a loan changes                           | Convex tries the webhook 5 times and waits longer after each failure: 30 s, 2 min, 8 min, 32 min. Then the notification is `undeliverable` and the admin page shows it with the reason. An admin can send it again. |
| Convex sends the same event twice                         | n8n must claim each key before it sends. Convex accepts one claim before a result. The second run sends nothing.                                                                                                    |
| n8n retries a write-back                                  | The same report gets the same answer again, so a retry after a lost response still leads to one send. A report that is older than the last one is refused.                                                          |
| The reminder workflow runs twice on one day               | Convex keeps one reminder for each loan and day. After `claimed` or `sent`, the second run gets an empty list or a refused claim. After `failed`, it claims the reminder again and sends it.                        |
| The email server fails                                    | The email node tries 3 times. Then n8n reports `failed`. A reminder is tried again on the next run. For a loan event, an admin can send it again.                                                                   |
| A Convex call from n8n fails                              | The HTTP node tries 3 times. Then the execution fails, the error workflow reports it, and the admin page shows it. In the reminder loop, one failing loan does not stop the others.                                 |
| n8n stops between the claim and the result                | The notification stays `claimed`. After 10 minutes the admin page shows it. The message may have gone out, so a person decides whether to send again.                                                               |
| Convex loses the run that delivers a webhook              | Convex runs a scheduled action at most one time. A job every 15 minutes finds a loan event that has waited longer than any backoff and starts a new delivery.                                                       |
| The tool comes back while the reminder run is in progress | Convex refuses the claim for a loan that is no longer out. No reminder goes to a person who returned the tool a minute ago.                                                                                         |
| Convex is down too                                        | The error workflow fails as well. Both executions stay in the n8n execution list with the status Error.                                                                                                             |

Two edges of the claim rule:

- Convex reads two reports with the same key, the same status, and the same
  millisecond timestamp as one report and its retry. Two runs that claim one
  message in the same millisecond are both accepted.
- The read endpoint has no single-use value. A captured, signed request for
  the overdue list works again for 5 minutes. HTTPS is what stops the capture.
