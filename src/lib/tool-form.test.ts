import { describe, expect, it } from "vitest";
import { EMPTY_TOOL, validateTool } from "./tool-form";

describe("validateTool", () => {
  it("accepts a complete listing", () => {
    expect(validateTool({ ...EMPTY_TOOL, name: "Cordless drill", description: "18 V." })).toEqual({});
  });

  it.each([
    ["", "Give the tool a name."],
    ["   ", "Give the tool a name."],
    ["a", "Use 2 characters or more."],
    ["x".repeat(61), "Use 60 characters or fewer."],
  ])("rejects the name %j", (name, message) => {
    expect(validateTool({ ...EMPTY_TOOL, name })).toEqual({ name: message });
  });

  it("rejects a name that contains a link, as the server does", () => {
    expect(validateTool({ ...EMPTY_TOOL, name: "Free drill at evil.example" })).toEqual({
      name: "A tool name cannot contain a link or an email address.",
    });
  });

  it("rejects a description that is too long and ignores outer spaces", () => {
    expect(validateTool({ ...EMPTY_TOOL, name: "Tent", description: "x".repeat(281) })).toEqual({
      description: "Use 280 characters or fewer.",
    });
    expect(validateTool({ ...EMPTY_TOOL, name: "Tent", description: ` ${"x".repeat(280)} ` })).toEqual({});
  });

  it("reports both fields at once", () => {
    expect(Object.keys(validateTool({ ...EMPTY_TOOL, description: "x".repeat(300) }))).toEqual([
      "name",
      "description",
    ]);
  });
});
