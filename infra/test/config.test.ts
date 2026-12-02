import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import example from "../deployment.example.json";
import {
  availabilityZoneOf,
  convexDeploymentName,
  emailFromAddress,
  loadDeploymentConfig,
  n8nHostName,
  parseDeploymentConfig,
} from "../lib/config";
import { settings } from "./support";

describe("the deployment settings", () => {
  it("accepts the example file", () => {
    expect(settings()).toMatchObject({
      region: "us-east-1",
      zoneName: "example.com",
      instanceType: "t4g.small",
    });
  });

  it("fills in the values that have a default", () => {
    const { account, region, hostedZoneId, zoneName, appUrl, convexSiteUrl, timezone } = example;
    const config = parseDeploymentConfig({
      account,
      region,
      hostedZoneId,
      zoneName,
      appUrl,
      convexSiteUrl,
      timezone,
    });
    expect(config).toMatchObject({
      n8nSubdomain: "n8n",
      emailFromName: "LendLoop",
      emailFromLocalPart: "no-reply",
      instanceType: "t4g.small",
      createDmarcRecord: false,
    });
    expect(config.alarmEmail).toBeUndefined();
    expect(config.amiId).toBeUndefined();
  });

  it("derives the names that the stack uses", () => {
    const config = settings();
    expect(n8nHostName(config)).toBe("n8n.example.com");
    expect(emailFromAddress(config)).toBe("no-reply@example.com");
    expect(convexDeploymentName(config)).toBe("happy-otter-123");
    expect(availabilityZoneOf(config)).toBe("us-east-1a");
    expect(availabilityZoneOf(settings({ availabilityZone: "us-east-1c" }))).toBe("us-east-1c");
  });

  it.each([
    ["an account ID that is too short", { account: "1234" }, "account"],
    ["a region that is not a region", { region: "virginia" }, "region"],
    ["a hosted zone ID in lower case", { hostedZoneId: "z123" }, "hostedZoneId"],
    ["an app address with plain http", { appUrl: "http://www.example.com" }, "appUrl"],
    [
      "a Convex address with a path",
      { convexSiteUrl: "https://happy-otter-123.convex.site/api" },
      "convexSiteUrl",
    ],
    [
      "a Convex address with a query string",
      { convexSiteUrl: "https://x.convex.site/?a=1" },
      "convexSiteUrl",
    ],
    ["a time zone that does not exist", { timezone: "Mars/Olympus" }, "timezone"],
    ["an alarm address that is not an address", { alarmEmail: "ops" }, "alarmEmail"],
    ["an image ID of another form", { amiId: "image-1" }, "amiId"],
    ["a sender name with a line break", { emailFromName: "Lend\nLoop" }, "emailFromName"],
  ])("refuses %s and names the field", (_label, change, field) => {
    expect(() => settings(change)).toThrow(new RegExp(`- ${field}: `));
  });

  it("refuses a field that it does not know, so a typing error is not silent", () => {
    expect(() => settings({ instanceTyp: "t4g.micro" })).toThrow(/The deployment settings are not valid/);
  });

  it("refuses a value that is not an object", () => {
    expect(() => parseDeploymentConfig("us-east-1")).toThrow(/- \(file\): /);
  });

  it("reads the settings from a file", () => {
    const filePath = path.join(mkdtempSync(path.join(tmpdir(), "lendloop-")), "deployment.json");
    writeFileSync(filePath, JSON.stringify(example));
    expect(loadDeploymentConfig(filePath).zoneName).toBe("example.com");
  });

  it("says how to make the file when it is not there", () => {
    expect(() => loadDeploymentConfig("/nowhere/deployment.json")).toThrow(/Copy deployment.example.json/);
  });
});
