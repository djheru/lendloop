import { describe, expect, it } from "vitest";
import { isRedirect, webhookUrlProblem } from "./webhookUrl";

describe("webhookUrlProblem", () => {
  it.each([
    "https://n8n.example.com/webhook/lendloop/loan-events",
    "http://localhost:5678/webhook/lendloop/loan-events",
    "http://127.0.0.1:5678/webhook/lendloop/loan-events",
    "http://[::1]:5678/webhook/lendloop/loan-events",
    "http://host.docker.internal:5678/webhook/lendloop/loan-events",
    "http://n8n:5678/webhook/lendloop/loan-events",
  ])("accepts %s", (url) => {
    expect(webhookUrlProblem(url)).toBeNull();
  });

  it("refuses plain HTTP for a host that is not local, because the event holds an email address", () => {
    expect(webhookUrlProblem("http://n8n.example.com/webhook/lendloop/loan-events")).toBe(
      "N8N_WEBHOOK_URL must use https:// for a host that is not local.",
    );
  });

  it.each(["ftp://n8n.example.com/x", "file:///etc/passwd", "javascript:alert(1)"])(
    "refuses %s, which is not a web address",
    (url) => {
      expect(webhookUrlProblem(url)).toBe("N8N_WEBHOOK_URL must start with https://.");
    },
  );

  it.each(["", "n8n.example.com", "not a url"])("refuses %j, which is not a URL", (url) => {
    expect(webhookUrlProblem(url)).toBe("N8N_WEBHOOK_URL is not a URL.");
  });
});

describe("isRedirect", () => {
  it.each([301, 302, 303, 307, 308])("is true for the status %d", (status) => {
    expect(isRedirect({ status, type: "basic" })).toBe(true);
  });

  it("is true for the answer that a browser gives for a redirect that it did not follow", () => {
    expect(isRedirect({ status: 0, type: "opaqueredirect" })).toBe(true);
  });

  it.each([200, 202, 299, 400, 401, 500])("is false for the status %d", (status) => {
    expect(isRedirect({ status, type: "basic" })).toBe(false);
  });
});
