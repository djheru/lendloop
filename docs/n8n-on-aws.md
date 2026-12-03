# n8n on AWS

The folder [`infra/`](../infra) is an AWS CDK app. It runs the n8n workflows of
LendLoop on one EC2 instance, with HTTPS in front and Amazon SES for email.
The instance uses the same n8n image, the same init scripts, and the same
workflow files as local development.

The instance holds nothing that cannot be made again. Convex owns all state,
the workflows are in this repository, and the secrets are in AWS Secrets
Manager. A new instance builds itself.

## What the stack makes

| Part                  | What                                                                                                                                                                                                           |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Network               | A VPC with one public subnet and no NAT gateway. A flow log of refused connections.                                                                                                                            |
| Instance              | One `t4g.small` with Amazon Linux 2023, an encrypted 20 GiB disk, and an Elastic IP address. No SSH key, no SSH port, and no SSH server.                                                                       |
| Setup of the instance | `cfn-init` installs Docker, the files, and a systemd unit. `cfn-signal` tells CloudFormation if n8n started.                                                                                                   |
| Later changes         | `cfn-hup` on the instance applies a new deployment in about one minute and restarts what changed.                                                                                                              |
| HTTPS                 | Caddy with a certificate from Let's Encrypt. It passes `POST /webhook/lendloop/*`, and `GET` or `HEAD /healthz`, and nothing else.                                                                             |
| n8n                   | The image of `docker-compose.yml`, pinned by digest, with SQLite. The editor listens on the loopback address only.                                                                                             |
| Secrets               | Four secrets in Secrets Manager. The instance reads them into memory each time the n8n unit starts.                                                                                                            |
| Email                 | An Amazon SES identity for the domain, with DKIM, SPF, and bounce records in the hosted zone. An IAM user for SMTP.                                                                                            |
| DNS                   | An `A` record for the n8n name.                                                                                                                                                                                |
| Access for a person   | Systems Manager Session Manager: a shell, and a port forward to the n8n editor.                                                                                                                                |
| Monitoring            | Container and setup logs in CloudWatch. Seven alarms to one SNS topic. One of them watches a Route 53 health check of the public address. A region other than `us-east-1` gets six alarms and no health check. |
| Maintenance           | Security updates each Sunday through Systems Manager. Automatic recovery when the hardware or the operating system fails.                                                                                      |

## What it costs

About 23 US dollars a month in `us-east-1`, at the prices of December 2026:

| Item                              | A month |
| --------------------------------- | ------- |
| `t4g.small`, on demand            | $12.30  |
| Public IPv4 address               | $3.65   |
| 20 GiB gp3 disk                   | $1.60   |
| 4 secrets                         | $1.60   |
| HTTPS health check                | $1.50   |
| CloudWatch: logs, metrics, alarms | $2.00   |
| Amazon SES, for 1,000 emails      | $0.10   |

## Before you start

- AWS CLI version 2, signed in to the account that holds the hosted zone:
  `aws sso login --profile <profile>` and `export AWS_PROFILE=<profile>`.
- The [Session Manager plugin](https://docs.aws.amazon.com/systems-manager/latest/userguide/session-manager-working-with-install-plugin.html)
  for the AWS CLI.
- The account is prepared for the CDK in the region, one time:
  `npx cdk bootstrap aws://<account>/<region>`.
- A deploy key of the Convex production deployment. Make one in the Convex
  dashboard under **Settings**, **Deploy keys**. Step 3 lists and changes
  environment variables and does nothing else in Convex. If you limit the
  key, give it `deployment:env:view` and `deployment:env:write`. Delete the
  key after step 3.
- The packages of the repository root: run `npm ci` there too. Step 3 uses
  the Convex CLI of the root.

## 1. Write the settings

```bash
cd infra
npm ci
cp deployment.example.json deployment.json
```

`deployment.json` names an AWS account, so Git ignores it.

| Field                                 | Value                                                                                                    |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `account`, `region`                   | Where the stack goes. The health check and its alarm exist in `us-east-1` only.                          |
| `zoneName`                            | The domain of the hosted zone. n8n and the sender address are in it.                                     |
| `hostedZoneId`                        | The Route 53 public hosted zone of `zoneName`.                                                           |
| `n8nSubdomain`                        | n8n answers on `<n8nSubdomain>.<zoneName>`. Default: `n8n`.                                              |
| `appUrl`                              | The address of the app. It is the link in the emails.                                                    |
| `convexSiteUrl`                       | The HTTP actions address of the Convex production deployment: `https://<name>.convex.site`.              |
| `emailFromName`, `emailFromLocalPart` | The sender: `emailFromName <emailFromLocalPart@zoneName>`. Defaults: `LendLoop` and `no-reply`.          |
| `timezone`                            | The time zone of the neighborhood. The reminders run at 09:00 in this zone.                              |
| `alarmEmail`                          | Optional. Alarms go to this address. AWS sends a message that you must confirm.                          |
| `instanceType`                        | Default: `t4g.small`.                                                                                    |
| `availabilityZone`                    | Optional. Default: `<region>a`.                                                                          |
| `amiId`                               | Optional. Without it, a deployment takes the newest Amazon Linux 2023 image. See "Replace the instance". |
| `createDmarcRecord`                   | `true` creates `_dmarc.<zoneName>`. Leave it `false` if the zone has that record.                        |

## 2. Deploy

```bash
npx cdk diff
npx cdk deploy
```

The first deployment takes about 13 minutes. A new instance of this type has
no processor credits, so its setup is slow. CloudFormation waits until the
instance reports that n8n is healthy. If the setup fails, CloudFormation
rolls back and removes the new instance. After a failed replacement in a
stack that exists, the reason is in the CloudWatch log group of the stack
output `LogGroupName`, in the stream `host/cfn-init`. A first deployment that
fails removes the log group too. To keep it, deploy with
`npx cdk deploy --no-rollback`.

After the deployment, n8n runs and answers on HTTPS. It does not work with
Convex yet: the two sides do not share their secrets.

## 3. Connect n8n to Convex

Do this step yourself, in your own terminal. The deploy key must not be in a
file of this repository.

```bash
export CONVEX_DEPLOY_KEY='prod:...'
npm run connect            # says what it would do
npm run connect -- --yes   # does it
unset CONVEX_DEPLOY_KEY
```

The first command prints the plan and changes nothing. It ends with exit
code 1 on purpose, so npm reports an error after the plan.

The second command makes two new HMAC secrets, writes them to Secrets Manager
and to Convex, sets `N8N_WEBHOOK_URL` in Convex, and restarts n8n. It reads no
secret from AWS and prints none. The Convex CLI, which it calls, reads the
current environment variables of the deployment to compare them, and prints
no value. The command stops if the deploy key belongs to another Convex
deployment than the one in the settings.

To rotate the two secrets later, run the same command again.

## 4. Let Amazon SES send

A new AWS account is in the SES sandbox: it sends to verified addresses only.
Until AWS lifts that limit, an email to another address fails, n8n reports
`failed` to Convex, and the admin page shows it.

An account that has production access already needs only the first step.

1. Check that the domain is verified: `aws sesv2 get-email-identity --email-identity <zoneName>`.
   The DKIM status is `SUCCESS` a few minutes after the deployment.
2. For a first test, verify your own address: `aws sesv2 create-email-identity --email-identity you@example.com`,
   and select the link in the message from AWS.
3. Ask AWS for production access in the SES console, under **Account dashboard**.
   AWS answers in about one day.

## 5. Check

```bash
curl -s -o /dev/null -w '%{http_code}\n' https://n8n.<zoneName>/healthz          # 200
curl -s -o /dev/null -w '%{http_code}\n' https://n8n.<zoneName>/                 # 404: the editor is not public
curl -s -o /dev/null -w '%{http_code}\n' -X POST -d '{}' \
  -H 'content-type: application/json' https://n8n.<zoneName>/webhook/lendloop/loan-events   # 401: no signature
```

Then ask to borrow a tool in the app. The lender gets an email, and the loan
shows "Request notice sent".

## Operate

**Open the n8n editor.** The stack output `EditorPortForward` is the command.
It opens the editor at <http://localhost:5679>. Use Chrome or Firefox: Safari
does not accept the login cookie of n8n without HTTPS. The first visit asks
you to create the owner account. Nobody on the internet can reach that page.

**Open a shell.** `aws ssm start-session --target <instance id>`.

**Read the logs.** `aws logs tail <LogGroupName> --follow`. The streams are
`containers/n8n`, `containers/caddy`, `containers/n8n-init`, and `host/...`.
On the instance: `journalctl -u lendloop-n8n`.

**Change a workflow.** Change it in local development, export it as
[`n8n/README.md`](../n8n/README.md) describes, commit, and run `npx cdk deploy`.
`cfn-hup` on the instance sees the change in about one minute, writes the new
files, and restarts n8n. CloudFormation does not wait for that restart, so
check the log stream `host/cfn-init` afterwards. A workflow file that you
delete from the repository stays on the instance until the instance is replaced.

For such a change, `npx cdk diff` says "There were no differences". The change
is in the metadata of the instance, and that view leaves metadata out.
`npx cdk diff --method=template` shows it, and `npx cdk deploy` applies it
without a new instance.

**Update an image.** The host Compose file pins each image with a tag and a
digest. Dependabot opens a pull request each month for a new version of
Caddy, and it changes the tag and the digest together. The merge changes the
repository only. Run `npx cdk deploy` afterwards, as for a workflow.

Dependabot does not update n8n. Both Compose files name the n8n image one
time, in the field `x-n8n-image`, and Dependabot cannot write that line.
Change it in both files in one commit: the tag in
[`docker-compose.yml`](../docker-compose.yml), and the tag with the digest
in [`infra/host/docker-compose.yml`](../infra/host/docker-compose.yml).
`docker buildx imagetools inspect n8nio/n8n:<version>` prints the digest.
Run the end-to-end tests with the local stack before you deploy.

The same is true for a pull request that updates the packages of `infra/`:
the merge does not change the stack. Look at `npx cdk diff --method=template`,
and then run `npx cdk deploy`.

**Restart n8n.** On the instance: `sudo systemctl restart lendloop-n8n`.

**Replace the instance.** Set or change `amiId` in the settings, and deploy.
The new instance takes the Elastic IP address over, and Caddy gets a new
certificate. Let's Encrypt gives 5 certificates for one name in a week, so do
not replace the instance more often than that. Without `amiId`, a deployment
replaces the instance each time AWS has published a new Amazon Linux image.

**Change the instance type.** Change `instanceType` and deploy. For a type
with the same processor architecture, CloudFormation stops the instance and
starts it again. A type with the other architecture needs another image, and
that replaces the instance.

**Alarms.** The topic of the stack output `AlarmTopicArn` gets a message when
a status check fails, memory is above 90 percent, the disk is above 80
percent, the processor is busy for 15 minutes or out of credits, or the
public health address does not answer.

## Remove

```bash
aws cloudformation update-termination-protection --no-enable-termination-protection --stack-name LendloopN8n
npx cdk destroy
```

Then remove `N8N_WEBHOOK_URL`, `LENDLOOP_WEBHOOK_SECRET`, and
`LENDLOOP_API_SECRET` from the Convex deployment. Convex then marks each loan
event as `undeliverable` again.

## Decisions and limits

- **One instance, no load balancer.** A load balancer costs more than the
  instance. During a restart or a replacement, Convex retries a webhook for
  43 minutes, and the reminders run one time a day.
- **No backup.** The SQLite database holds failed executions of the last
  week, the editor account, and credentials that the init step makes again.
- **Port 443 is open to the internet.** Convex has no fixed addresses. Caddy
  passes the webhook path and a health path, and the workflow checks an HMAC
  signature. Nothing limits the rate of requests at the edge: the processor
  alarm is the signal.
- **The metadata service answers the host only.** The hop limit is 1, so a
  process in a container cannot get the credentials of the instance role.
- **The environment of the long-running n8n container holds one secret**,
  the key that encrypts the credentials in the n8n database. The plain HMAC
  secrets and the SMTP password go to the init container only. It stores
  them as encrypted credentials, and it is removed after it ran.
- **An IAM user for SMTP.** Amazon SES takes SMTP logins from an IAM user
  only. The user can send from one address of one identity, and its access
  key is in Secrets Manager.
- **Secrets do not rotate on a schedule.** `npm run connect` rotates the two
  shared secrets on both sides. n8n reads its secrets when it starts. So from
  the write to Convex until the restart of n8n ends, about one minute, a
  webhook fails and Convex tries it again.
- **A change that `cfn-hup` applies can fail without a failed deployment.**
  CloudFormation waits for the instance on its first start only.
- **`cfn-hup` takes its first look as its starting point.** A change that is
  deployed in the first minute after a new instance is ready reaches the
  instance together with the next change.
- **The processor credit mode is `standard`.** The default for this instance
  type has no cost ceiling. With `standard`, an instance that is busy for too
  long gets slow, and an alarm reports it. An idle n8n earns far more credits
  than it uses.
- **n8n runs Code nodes in its internal task runner**, as in local development.
- **The stack runs in `us-east-1`** since 2026-12-01. No other region was tested.
