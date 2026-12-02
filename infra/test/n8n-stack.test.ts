import { readdirSync } from "node:fs";
import path from "node:path";
import { Validations } from "aws-cdk-lib";
import { Match } from "aws-cdk-lib/assertions";
import * as ec2 from "aws-cdk-lib/aws-ec2";
import { AwsSolutionsChecks } from "cdk-nag";
import { beforeAll, describe, expect, it } from "vitest";
import { OUTPUTS } from "../lib/n8n-stack";
import { build, buildApp, fileText, HOST_LOGICAL_ID, initOf, resourcesOfType } from "./support";
import type { Built } from "./support";

const REPOSITORY = path.resolve(__dirname, "..", "..");

describe("the n8n stack", () => {
  let built: Built;
  beforeAll(() => {
    built = build();
  });

  describe("the AWS Solutions rules of cdk-nag", () => {
    it("pass, with the findings that the stack accepts", () => {
      const { app } = buildApp();
      Validations.of(app).addPlugins(new AwsSolutionsChecks(app));
      expect(() => app.synth()).not.toThrow();
    });

    it("stop the synthesis for a finding that nobody accepted", () => {
      const { app, stack } = buildApp();
      const vpc = stack.node.findChild("Vpc") as ec2.Vpc;
      new ec2.SecurityGroup(stack, "OpenToAll", { vpc }).addIngressRule(ec2.Peer.anyIpv4(), ec2.Port.tcp(22));
      Validations.of(app).addPlugins(new AwsSolutionsChecks(app));
      expect(() => app.synth()).toThrow(/The Security Group allows for 0\.0\.0\.0\/0/);
    });
  });

  describe("the network", () => {
    it("lets HTTPS in and nothing else: no SSH", () => {
      const [group] = resourcesOfType(built.json, "AWS::EC2::SecurityGroup");
      expect(group?.Properties.SecurityGroupIngress).toEqual([
        expect.objectContaining({ CidrIp: "0.0.0.0/0", IpProtocol: "tcp", FromPort: 443, ToPort: 443 }),
      ]);
    });

    it("lets HTTPS and SMTP with TLS out and nothing else", () => {
      const [group] = resourcesOfType(built.json, "AWS::EC2::SecurityGroup");
      const ports = (group?.Properties.SecurityGroupEgress as { FromPort: number; ToPort: number }[]).map(
        ({ FromPort, ToPort }) => [FromPort, ToPort],
      );
      expect(ports).toEqual([
        [443, 443],
        [465, 465],
      ]);
    });

    it("has one public subnet in the zone of the settings, and no NAT gateway", () => {
      built.template.resourceCountIs("AWS::EC2::Subnet", 1);
      built.template.resourceCountIs("AWS::EC2::NatGateway", 0);
      built.template.hasResourceProperties("AWS::EC2::Subnet", { AvailabilityZone: "us-east-1a" });
      const other = build({ availabilityZone: "us-east-1c" });
      other.template.hasResourceProperties("AWS::EC2::Subnet", { AvailabilityZone: "us-east-1c" });
    });

    it("logs the connections that the security group refused", () => {
      built.template.hasResourceProperties("AWS::EC2::FlowLog", { TrafficType: "REJECT" });
    });
  });

  describe("the instance", () => {
    const host = () => built.json.Resources[HOST_LOGICAL_ID];

    it("answers the metadata service to the host only, with a session token", () => {
      expect(host()?.Properties.MetadataOptions).toEqual({
        HttpTokens: "required",
        HttpPutResponseHopLimit: 1,
      });
    });

    it("has an encrypted disk, no SSH key, and a ceiling on processor cost", () => {
      expect(host()?.Properties.BlockDeviceMappings).toEqual([
        { DeviceName: "/dev/xvda", Ebs: { Encrypted: true, VolumeSize: 20, VolumeType: "gp3" } },
      ]);
      expect(host()?.Properties).not.toHaveProperty("KeyName");
      expect(host()?.Properties.CreditSpecification).toEqual({ CPUCredits: "standard" });
    });

    it("takes the newest Amazon Linux 2023 image for its processor", () => {
      expect(JSON.stringify(host()?.Properties.ImageId)).toContain("al2023amikernel61arm64");
      const intel = build({ instanceType: "t3.small" });
      expect(JSON.stringify(intel.json.Resources[HOST_LOGICAL_ID]?.Properties.ImageId)).toContain("x8664");
    });

    it("takes the image of the settings when there is one", () => {
      const pinned = build({ amiId: "ami-0123456789abcdef0" });
      expect(pinned.json.Resources[HOST_LOGICAL_ID]?.Properties.ImageId).toBe("ami-0123456789abcdef0");
    });

    it("must report a good setup to CloudFormation in 20 minutes", () => {
      expect(host()?.CreationPolicy).toEqual({ ResourceSignal: { Count: 1, Timeout: "PT20M" } });
      const userData = JSON.stringify(host()?.Properties.UserData);
      expect(userData).toContain(`cfn-init -v --region`);
      expect(userData).toContain(`--resource ${HOST_LOGICAL_ID} -c default`);
      expect(userData).toContain("cfn-signal -e $?");
    });
  });

  describe("the role of the instance", () => {
    const statements = () => {
      const [policy] = Object.entries(built.json.Resources)
        .filter(([id]) => id.startsWith("HostRoleDefaultPolicy"))
        .map(([, resource]) => resource);
      return (
        policy?.Properties.PolicyDocument as { Statement: { Action: string | string[]; Resource: unknown }[] }
      ).Statement;
    };
    const actions = () => statements().flatMap(({ Action }) => Action);

    it("reads the four secrets of this stack and no other secret", () => {
      const secretIds = Object.entries(built.json.Resources)
        .filter(([, resource]) => resource.Type === "AWS::SecretsManager::Secret")
        .map(([id]) => ({ Ref: id }));
      const statement = statements().find(({ Action }) => Action.includes("secretsmanager:GetSecretValue"));
      expect(secretIds).toHaveLength(4);
      expect(statement?.Resource).toEqual(expect.arrayContaining(secretIds));
      expect(statement?.Resource).toHaveLength(4);
    });

    it("cannot write a secret, read a bucket, or act on another service", () => {
      expect(actions().sort()).toEqual([
        "cloudformation:DescribeStackResource",
        "cloudformation:SignalResource",
        "cloudwatch:PutMetricData",
        "ec2:AssociateAddress",
        "logs:CreateLogStream",
        "logs:DescribeLogStreams",
        "logs:PutLogEvents",
        "secretsmanager:DescribeSecret",
        "secretsmanager:GetSecretValue",
      ]);
    });

    it("can take one Elastic IP address: the one of this stack", () => {
      const statement = statements().find(({ Action }) => Action === "ec2:AssociateAddress");
      expect(JSON.stringify(statement?.Resource)).toContain(
        'elastic-ip/",{"Fn::GetAtt":["HostAddress","AllocationId"]}',
      );
    });

    it("has Session Manager and no other managed policy", () => {
      built.template.hasResourceProperties("AWS::IAM::Role", {
        ManagedPolicyArns: [
          {
            "Fn::Join": [
              "",
              ["arn:", { Ref: "AWS::Partition" }, ":iam::aws:policy/AmazonSSMManagedInstanceCore"],
            ],
          },
        ],
      });
    });
  });

  describe("the cfn-init configuration", () => {
    const init = () => initOf(built.json);

    it("runs the steps in one order: address, reloader, install, agent, stack", () => {
      expect(init().configSets).toEqual({ default: ["address", "reloader", "install", "agent", "stack"] });
    });

    it("takes the Elastic IP address before any other step", () => {
      expect(JSON.stringify(init().address?.commands?.["01-associate-address"]?.command)).toContain(
        '"/opt/lendloop/bin/associate-address.sh",{"Fn::GetAtt":["HostAddress","AllocationId"]},{"Fn::GetAtt":["HostAddress","PublicIp"]},"us-east-1"',
      );
    });

    it("makes cfn-hup watch the metadata of the instance and run cfn-init again", () => {
      const hook = fileText(init().reloader?.files?.["/etc/cfn/hooks.d/cfn-auto-reloader.conf"]);
      expect(hook).toContain(`path=Resources.${HOST_LOGICAL_ID}.Metadata.AWS::CloudFormation::Init`);
      expect(hook).toContain(`--resource ${HOST_LOGICAL_ID} --region us-east-1 --configsets default`);
      expect(fileText(init().reloader?.files?.["/etc/cfn/cfn-hup.conf"])).toContain("interval=1");
      expect(init().reloader?.services?.systemd["cfn-hup"]).toMatchObject({
        enabled: true,
        ensureRunning: true,
      });
    });

    it("installs Docker, the CloudWatch agent, and one checked release of Docker Compose", () => {
      expect(Object.keys(init().install?.packages?.yum ?? {})).toEqual(["docker", "amazon-cloudwatch-agent"]);
      expect(init().install?.commands?.["01-install-compose"]?.command).toEqual([
        "/opt/lendloop/bin/install-compose.sh",
        "v5.7.2",
        "e3afd91588e494ff309fced4ad40c5fa93ababe54c1c2eeffe90865719d8d0db",
      ]);
    });

    it("stops the SSH server, because a person uses Session Manager", () => {
      expect(init().install?.commands?.["02-stop-ssh-server"]?.command).toBe("systemctl disable --now sshd");
    });

    it("uses the checksum of the other processor for an Intel instance", () => {
      const intel = initOf(build({ instanceType: "t3.small" }).json);
      expect(intel.install?.commands?.["01-install-compose"]?.command).toContain(
        "e14235d9c622c5bd57eb8adeed4a0f7308c7f3862e6812dd843f6fe27f1307cc",
      );
    });

    it("gives the host the init scripts and the workflows of the repository, and no other file from it", () => {
      const fromRepository = Object.keys(init().stack?.files ?? {}).filter((file) =>
        file.startsWith("/opt/lendloop/n8n/"),
      );
      const expected = [
        ...readdirSync(path.join(REPOSITORY, "n8n/init")).map((name) => `/opt/lendloop/n8n/init/${name}`),
        ...readdirSync(path.join(REPOSITORY, "n8n/workflows")).map(
          (name) => `/opt/lendloop/n8n/workflows/${name}`,
        ),
      ];
      expect(fromRepository.sort()).toEqual(expected.sort());
      expect(fromRepository.some((file) => file.includes(".env"))).toBe(false);
      expect(init().stack?.sources).toBeUndefined();
    });

    it("writes the settings of the host with the names of the secrets, never a value", () => {
      const text = fileText(init().stack?.files?.["/opt/lendloop/host.env"]);
      expect(text.split("\n").filter(Boolean)).toEqual([
        "AWS_REGION=us-east-1",
        "N8N_HOSTNAME=n8n.example.com",
        "LOG_GROUP=<ref>",
        "GENERIC_TIMEZONE=America/New_York",
        "LENDLOOP_API_BASE_URL=https://happy-otter-123.convex.site",
        "LENDLOOP_APP_URL=https://www.example.com",
        "LENDLOOP_EMAIL_FROM=LendLoop <no-reply@example.com>",
        "LENDLOOP_SMTP_HOST=email-smtp.us-east-1.amazonaws.com",
        "LENDLOOP_SMTP_PORT=465",
        "LENDLOOP_SMTP_SECURE=true",
        "SECRET_ID_ENCRYPTION_KEY=<ref>",
        "SECRET_ID_WEBHOOK=<ref>",
        "SECRET_ID_API=<ref>",
        "SECRET_ID_SMTP=<ref>",
      ]);
    });

    it("restarts the n8n stack when one of its files changes", () => {
      const service = init().stack?.services?.systemd["lendloop-n8n"];
      expect(service).toMatchObject({ enabled: true, ensureRunning: true });
      expect(service?.files).toEqual(Object.keys(init().stack?.files ?? {}));
    });

    it("starts the CloudWatch agent before the n8n stack, with the setup logs and two metrics", () => {
      const agent = JSON.parse(
        fileText(init().agent?.files?.["/opt/lendloop/cloudwatch-agent.json"]).replaceAll(
          '"<ref>"',
          '"group"',
        ),
      ) as {
        metrics: { namespace: string; metrics_collected: object };
        logs: { logs_collected: { files: { collect_list: { file_path: string }[] } } };
      };
      expect(agent.metrics.namespace).toBe("LendLoop/N8nHost");
      expect(Object.keys(agent.metrics.metrics_collected)).toEqual(["mem", "disk"]);
      expect(agent.logs.logs_collected.files.collect_list.map((entry) => entry.file_path)).toContain(
        "/var/log/cfn-init.log",
      );
    });
  });

  describe("the secrets", () => {
    it("are four, and AWS makes the three random ones from hexadecimal characters", () => {
      built.template.resourceCountIs("AWS::SecretsManager::Secret", 4);
      const generated = resourcesOfType(built.json, "AWS::SecretsManager::Secret").filter(
        (secret) => secret.Properties.GenerateSecretString !== undefined,
      );
      expect(generated).toHaveLength(3);
      for (const secret of generated) {
        expect(secret.Properties.GenerateSecretString).toEqual({
          PasswordLength: 64,
          ExcludePunctuation: true,
          ExcludeUppercase: true,
          ExcludeCharacters: "ghijklmnopqrstuvwxyz",
          IncludeSpace: false,
        });
      }
    });

    it("hold the SMTP key as a reference: the template has no value of a key", () => {
      built.template.hasResourceProperties("AWS::SecretsManager::Secret", {
        SecretString: Match.objectLike({
          "Fn::Join": [
            "",
            Match.arrayWith([
              { "Fn::GetAtt": [Match.stringLikeRegexp("^SmtpAccessKey"), "SecretAccessKey"] },
            ]),
          ],
        }),
      });
    });

    it("let the SMTP user send from one address of one identity, and do nothing else", () => {
      built.template.hasResourceProperties("AWS::IAM::Policy", {
        Users: [{ Ref: Match.stringLikeRegexp("^SmtpUser") }],
        PolicyDocument: {
          Statement: [
            {
              Action: "ses:SendRawEmail",
              Effect: "Allow",
              Condition: { StringEquals: { "ses:FromAddress": "no-reply@example.com" } },
              Resource: Match.anyValue(),
            },
          ],
          Version: "2012-10-17",
        },
      });
    });
  });

  describe("DNS and email", () => {
    it("points the n8n name at the Elastic IP address", () => {
      built.template.hasResourceProperties("AWS::Route53::RecordSet", {
        Name: "n8n.example.com.",
        Type: "A",
        HostedZoneId: "Z0123456789EXAMPLE",
        ResourceRecords: [{ "Fn::GetAtt": ["HostAddress", "PublicIp"] }],
      });
    });

    it("lets Amazon SES send for the domain: three DKIM records and a bounce domain with SPF", () => {
      built.template.hasResourceProperties("AWS::SES::EmailIdentity", {
        EmailIdentity: "example.com",
        MailFromAttributes: { MailFromDomain: "bounce.example.com" },
      });
      const records = resourcesOfType(built.json, "AWS::Route53::RecordSet").map(
        (record) => record.Properties.Type,
      );
      expect(records.filter((type) => type === "CNAME")).toHaveLength(3);
      expect(records).toContain("MX");
    });

    it("leaves the DMARC record of the zone alone, unless the settings ask for one", () => {
      const names = (json: Built["json"]) =>
        resourcesOfType(json, "AWS::Route53::RecordSet").map((record) => record.Properties.Name);
      expect(names(built.json)).not.toContain("_dmarc.example.com.");
      expect(names(build({ createDmarcRecord: true }).json)).toContain("_dmarc.example.com.");
    });
  });

  describe("monitoring", () => {
    it("recovers the instance when its hardware fails, and restarts it when it does not answer", () => {
      built.template.hasResourceProperties("AWS::CloudWatch::Alarm", {
        MetricName: "StatusCheckFailed_System",
        AlarmActions: Match.arrayWith(["arn:aws:automate:us-east-1:ec2:recover"]),
      });
      built.template.hasResourceProperties("AWS::CloudWatch::Alarm", {
        MetricName: "StatusCheckFailed_Instance",
        AlarmActions: Match.arrayWith(["arn:aws:automate:us-east-1:ec2:reboot"]),
      });
    });

    it("sends every alarm to the topic, and the topic to the address of the settings", () => {
      const alarms = resourcesOfType(built.json, "AWS::CloudWatch::Alarm");
      expect(alarms).toHaveLength(7);
      for (const alarm of alarms) {
        expect(JSON.stringify(alarm.Properties.AlarmActions)).toContain("AlarmTopic");
      }
      built.template.hasResourceProperties("AWS::SNS::Subscription", {
        Protocol: "email",
        Endpoint: "ops@example.com",
      });
    });

    it("has no subscription when the settings have no address", () => {
      const { alarmEmail: _alarmEmail, ...withoutAddress } = { alarmEmail: undefined };
      build({ ...withoutAddress, alarmEmail: undefined }).template.resourceCountIs(
        "AWS::SNS::Subscription",
        0,
      );
    });

    it("asks the public health address, in the one region where Route 53 has the metric", () => {
      built.template.hasResourceProperties("AWS::Route53::HealthCheck", {
        HealthCheckConfig: Match.objectLike({
          Type: "HTTPS",
          FullyQualifiedDomainName: "n8n.example.com",
          ResourcePath: "/healthz",
          Port: 443,
        }),
      });
      const elsewhere = build({ region: "eu-west-1" });
      elsewhere.template.resourceCountIs("AWS::Route53::HealthCheck", 0);
      elsewhere.template.resourceCountIs("AWS::CloudWatch::Alarm", 6);
    });

    it("starts the health check after the instance reported that n8n runs", () => {
      const [healthCheck] = Object.values(built.json.Resources).filter(
        (resource) => resource.Type === "AWS::Route53::HealthCheck",
      );
      expect((healthCheck as { DependsOn?: string[] }).DependsOn).toContain(HOST_LOGICAL_ID);
    });

    it("does not fire the processor credit alarm for a new instance, which starts with no credits", () => {
      built.template.hasResourceProperties("AWS::CloudWatch::Alarm", {
        MetricName: "CPUCreditBalance",
        Threshold: 10,
        EvaluationPeriods: 12,
        Period: 300,
      });
    });

    it("installs security updates each week, and not at the moment of the deployment", () => {
      built.template.hasResourceProperties("AWS::SSM::Association", {
        Name: "AWS-RunPatchBaseline",
        ApplyOnlyAtCronInterval: true,
        Parameters: { Operation: ["Install"], RebootOption: ["RebootIfNeeded"] },
        Targets: [{ Key: "InstanceIds", Values: [{ Ref: HOST_LOGICAL_ID }] }],
      });
    });

    it("keeps the logs of the host for one month", () => {
      built.template.allResourcesProperties("AWS::Logs::LogGroup", { RetentionInDays: 30 });
    });
  });

  describe("the stack itself", () => {
    it("has the outputs that the connect script reads", () => {
      expect(Object.keys(built.json.Outputs)).toEqual(expect.arrayContaining(Object.values(OUTPUTS)));
      expect(built.json.Outputs[OUTPUTS.webhookUrl]?.Value).toBe(
        "https://n8n.example.com/webhook/lendloop/loan-events",
      );
      expect(built.json.Outputs[OUTPUTS.convexDeployment]?.Value).toBe("happy-otter-123");
    });

    it("cannot be deleted by accident", () => {
      expect(built.stack.terminationProtection).toBe(true);
    });

    it("needs no AWS call to synthesize: no lookup is missing", () => {
      expect(built.app.synth().manifest.missing ?? []).toEqual([]);
    });

    it("has no Lambda function and no S3 asset", () => {
      built.template.resourceCountIs("AWS::Lambda::Function", 0);
      expect(JSON.stringify(built.json)).not.toContain("cdk-hnb659fds-assets");
    });
  });
});
