# n8n operator notes

These notes are for n8n in local development. [`docs/n8n-on-aws.md`](../docs/n8n-on-aws.md)
describes n8n on AWS, which uses the same image, the same init scripts, and
the same workflow files.

n8n sends the LendLoop emails. Convex owns all state. The contract is in
[`docs/automation-contract.md`](../docs/automation-contract.md).

| Workflow                     | ID                     | Trigger                                                   |
| ---------------------------- | ---------------------- | --------------------------------------------------------- |
| LendLoop: loan notifications | `lendloop-loan-events` | `POST http://localhost:5678/webhook/lendloop/loan-events` |
| LendLoop: overdue reminders  | `lendloop-overdue`     | Every day at 09:00 (`GENERIC_TIMEZONE`), or manual        |
| LendLoop: error handler      | `lendloop-errors`      | A failed execution of the other two workflows             |

## How the init step works

`docker compose up -d` starts the one-shot service `n8n-init` before `n8n`.
It runs [`init/import.sh`](init/import.sh), which does these steps:

1. Checks `n8n/.env`. It stops if a value is missing or is a placeholder.
2. Creates three credentials from the environment: `LendLoop webhook HMAC secret`,
   `LendLoop API HMAC secret`, and `LendLoop SMTP`. n8n encrypts them with
   `N8N_ENCRYPTION_KEY`. The repository has no credential data.
3. Writes `LENDLOOP_API_BASE_URL`, `LENDLOOP_APP_URL`, and `LENDLOOP_EMAIL_FROM` into
   the `Settings` node of each workflow. The committed files have a `${LENDLOOP_...}`
   token there. The error handler has the first of the three only.
4. Imports the workflows and publishes all three. n8n does not run an error
   workflow that is not published.

The credentials and the workflows have fixed IDs. A second run updates them and
makes no copy. The script stores a fingerprint of its input in the n8n volume.
If nothing changed, it does nothing.

Workflows cannot read the container environment (`$env`). That is the n8n 2.x
default, and `docker-compose.yml` keeps it. Secrets are only in credentials.

## Change a setting or a secret

1. Edit `n8n/.env`.
2. Run `docker compose up -d`. Compose runs the init step again and starts n8n again.

Export your editor changes first (next section). The import replaces them.

## Change a workflow

In the editor:

1. Open <http://localhost:5678>, edit the workflow, and save it.
2. Run `docker compose run --rm n8n-export`.
3. Review `git diff n8n/workflows` and commit.

The export writes each workflow back to its file in `n8n/workflows`. It removes
instance data and pinned data, and it puts the `${LENDLOOP_...}` tokens back. It
stops if a file contains a secret value from `n8n/.env`. A workflow references a
credential by ID and name only.

In a JSON file:

1. Edit the file in `n8n/workflows`.
2. Run `docker compose up -d`. A running n8n uses the new version after about 10 seconds.

To discard editor changes and load the files again, run
`docker compose run --rm n8n-init --force`.

Do not change a workflow ID or a credential ID. The error workflow setting, the
credential references, and the import use these IDs.

## Run the overdue reminders now

```sh
docker compose exec -e N8N_RUNNERS_BROKER_PORT=5681 n8n \
  n8n execute --id=lendloop-overdue > /dev/null && echo "run ok" || echo "run failed"
```

- `n8n execute` starts from the `Run manually` node. It cannot start from a Schedule Trigger.
- The second n8n process needs its own task broker port. Without the variable, the command stops with "port 5679 is already in use".
- The command prints the full execution data, which has recipient addresses. The redirect hides it.

You can also open the workflow in the editor and run it from the `Run manually` trigger.

A manual run is safe. Convex returns only the loans that still need a reminder today.

## See executions and errors

- Emails: <http://localhost:8025> (Mailpit). No email leaves the machine.
- Executions: <http://localhost:5678>, then **Overview > Executions**, or the **Executions** tab of a workflow. Local n8n saves successful and failed executions and deletes them after 14 days. Those are its defaults: the workflow files do not say what to save for a successful execution, so that n8n on AWS can save failed executions only.
- A failed email send is not a failed execution. The workflow reports `failed` to Convex, and the execution shows the error output of the send node.
- Every other failure is a failed execution. `LendLoop: error handler` then posts it to `POST /automation/v1/errors`.
- If Convex is not reachable, the error handler fails too. Both executions stay in the list with the status **Error**.
- Init output: `docker compose logs n8n-init`. n8n output: `docker compose logs -f n8n`.

The first visit to <http://localhost:5678> shows **Set up owner account**. The
workflows run before you do that. The account you create owns the imported
workflows and credentials.

Create the owner account before any other machine can reach n8n. Until the
account exists, the first person who opens the address can create it and then
owns the instance. Docker Compose binds the port to `127.0.0.1` for that
reason. If you use a tunnel, forward only the path `/webhook/lendloop/`.

## See an overdue reminder

The app refuses a request that starts more than one day in the past, so this
command creates an overdue loan for you. Write the email address of an
account that has signed in to the app. Then run the reminder workflow and
look in Mailpit and on **My requests**.

```bash
npx convex run seed:overdueLoan '{"borrowerEmail":"user@example.com"}'
docker compose exec -e N8N_RUNNERS_BROKER_PORT=5681 n8n \
  n8n execute --id=lendloop-overdue > /dev/null && echo "run ok"
```

The lender of that loan is a demo neighbor, who gets no email and does not
take this tool back. An admin ends the loan with **Mark returned** on the
admin page.

## If your setup is different

- **Convex cloud deployment.** n8n in Docker reaches Convex over the
  internet. `LENDLOOP_API_BASE_URL` in `n8n/.env` must be the Convex site
  address, `https://<deployment>.convex.site`. `npm run setup:automation`
  writes it only when it creates `n8n/.env`. If the file exists, change the
  value by hand and run `docker compose up -d`.
  Convex in the cloud cannot reach `localhost:5678`, so n8n needs a public
  address from a tunnel. Do these steps in this order:
  1. Create the n8n owner account at <http://localhost:5678>. Until it
     exists, the first person who opens the public address can create it and
     then owns your n8n.
  2. Start the tunnel. Forward only the path `/webhook/lendloop/` if your
     tunnel can do that.
  3. Run
     `npm run setup:automation -- --webhook-url=https://<your-tunnel>/webhook/lendloop/loan-events`.
- **Linux.** The local Convex backend listens on `127.0.0.1`. A container on
  Linux cannot reach that address through `host.docker.internal`. Use a Convex
  cloud deployment, or run the n8n container with host networking. This setup
  was verified on macOS with Docker Desktop only.

## Known n8n behavior

- A daily Schedule Trigger can fire two times in the hour that repeats when daylight saving time ends ([n8n issue 42070](https://github.com/n8n-io/n8n/issues/42070), closed as not planned). 09:00 is outside that hour. A second run is also harmless, because Convex accepts one claim for a reminder before a result, and no claim after `sent`.
- n8n answers `422` to a request with `content-type: application/json` and a body that is not JSON. This happens before the workflow runs, so the answer is not `401`.
- The loan webhook answers `400` to a request with a valid signature and a payload outside the contract, for example an unknown `type`.
- n8n 2.48.7 runs Code nodes in the internal task runner and logs that this mode is deprecated. Only `LendLoop: loan notifications` has Code nodes.
- At each start, n8n logs "Failed to start Python task runner in internal mode", because its image has no Python. No LendLoop workflow has Python code, so nothing is missing.
