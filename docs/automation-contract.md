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

n8n holds no durable state. Convex decides whether a message may be sent.
n8n asks first (`claimed`), sends, and then reports the result.

## Secrets

Two different secrets, one for each direction. A leak of one secret does not
let an attacker forge messages in the other direction.

| Name                      | Signed by | Verified by |
| ------------------------- | --------- | ----------- |
| `LENDLOOP_WEBHOOK_SECRET` | Convex    | n8n         |
| `LENDLOOP_API_SECRET`     | n8n       | Convex      |

Both systems read the secrets from environment variables. No secret is in the
source code or in an exported workflow file.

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
4. Verify the signature against the raw request bytes, before any JSON parsing.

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
x-lendloop-timestamp: 1795000000000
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
| `key`                       | Idempotency key of this notification. Opaque to n8n.                                          |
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

The payload has no user IDs, no loan ID, no family names, no tool description,
and no contact details of the counterpart.

n8n must answer:

| Status | When                                               |
| ------ | -------------------------------------------------- |
| `2xx`  | The signature is valid and n8n accepted the event. |
| `401`  | The signature or the timestamp is not valid.       |

Convex treats every other outcome as a failure. It retries with exponential
backoff, at most 5 attempts. After the last attempt the notification becomes
`undeliverable` and an admin sees it in the app. Convex can send the same `key`
more than one time. The `claimed` step below makes that safe.

## n8n to Convex: HTTP API

Base URL: the Convex site URL, for example `http://127.0.0.1:3211` in local
development or `https://<deployment>.convex.site` in the cloud.

Common responses:

| Status | Body                                         | Meaning                             |
| ------ | -------------------------------------------- | ----------------------------------- |
| `400`  | `{"error":"invalid_request","issues":[...]}` | The body failed validation.         |
| `401`  | `{"error":"invalid_signature"}`              | Missing, stale, or wrong signature. |
| `404`  | `{"error":"unknown_key"}`                    | No notification has this key.       |
| `413`  | `{"error":"payload_too_large"}`              | The body is larger than 16 KiB.     |

### `GET /automation/v1/overdue-loans`

Returns the approved loans whose end date is before today (UTC) and that still
need a reminder today. A loan that already has a reminder for today in status
`claimed` or `sent` is not in the list. A loan whose reminder for today is
`failed` is in the list again.

```json
{
  "asOf": "2026-11-22",
  "loans": [
    {
      "key": "kd7c2m9x4q1r8s5t3v6w0y2z4a6b8c1d:2026-11-22",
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

The list has at most 100 loans. `key` is the idempotency key of today's
reminder for that loan. n8n treats it as opaque.

### `POST /automation/v1/notifications`

Reports the delivery state of one notification. n8n uses it for loan events
and for overdue reminders.

```json
{ "key": "kd7c...:2026-11-22", "status": "claimed" }
```

```json
{ "key": "kd7c...:2026-11-22", "status": "failed", "error": "SMTP timeout" }
```

| Field    | Rule                                                                       |
| -------- | -------------------------------------------------------------------------- |
| `key`    | Required. The `key` from the webhook or from the overdue list.             |
| `status` | Required. `claimed`, `sent`, or `failed`.                                  |
| `error`  | Optional. Short text, at most 300 characters. Convex stores it for admins. |

Response, status `200`:

```json
{ "accepted": true, "status": "claimed" }
```

`accepted` tells n8n whether this call changed the state. `status` is the state
after the call.

| Current state                    | Report             | Result                            | `accepted` |
| -------------------------------- | ------------------ | --------------------------------- | ---------- |
| none (reminder key)              | `claimed`          | Creates the reminder as `claimed` | `true`     |
| `queued`, `dispatched`, `failed` | `claimed`          | `claimed`                         | `true`     |
| `claimed`                        | `claimed`          | No change                         | `false`    |
| `claimed`                        | `sent`             | `sent`                            | `true`     |
| `claimed`                        | `failed`           | `failed`                          | `true`     |
| `sent`                           | anything           | No change                         | `false`    |
| `sent`                           | `sent`             | No change                         | `false`    |
| `failed`                         | `failed`           | No change                         | `false`    |
| `queued`, `dispatched`           | `sent` or `failed` | No change                         | `false`    |

Rules for n8n:

1. Report `claimed` before it sends anything.
2. Send only if `accepted` is `true`.
3. Report `sent` or `failed` after the send.

These rules give at-most-once delivery for each key. A retry of any call is
safe. A second run of a workflow on the same day sends nothing twice. If n8n
stops between `claimed` and the result, the notification stays `claimed` and
an admin sees it as unconfirmed.

### `POST /automation/v1/errors`

The n8n error workflow reports a failed execution.

```json
{
  "executionId": "231",
  "workflowName": "LendLoop: overdue reminders",
  "nodeName": "Send reminder email",
  "message": "connect ECONNREFUSED 172.18.0.3:1025"
}
```

| Field          | Rule                                             |
| -------------- | ------------------------------------------------ |
| `executionId`  | Required. Convex uses it to drop duplicates.     |
| `workflowName` | Required. At most 120 characters.                |
| `nodeName`     | Optional. At most 120 characters.                |
| `message`      | Required. Convex keeps the first 500 characters. |

Response, status `200`: `{"recorded": true}`, or `{"recorded": false}` for a
duplicate `executionId`.

Do not put recipient data in `message`.
