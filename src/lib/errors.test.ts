import { ConvexError } from "convex/values";
import { describe, expect, it } from "vitest";
import { appErrorFrom, FALLBACK_ERROR_MESSAGE, messageFromError } from "./errors";

describe("messageFromError", () => {
  it("shows the message of an expected failure", () => {
    const error = new ConvexError({
      code: "CONFLICT",
      message: "You already have an open request for this tool.",
    });
    expect(messageFromError(error)).toBe("You already have an open request for this tool.");
  });

  it.each([
    ["a bug", new Error("Cannot read properties of undefined")],
    ["a ConvexError with another shape", new ConvexError("boom")],
    ["something that is not an error", "nope"],
    ["nothing", undefined],
  ])("hides the detail of %s", (_label, error) => {
    expect(messageFromError(error)).toBe(FALLBACK_ERROR_MESSAGE);
  });
});

describe("appErrorFrom", () => {
  it("returns the code and the field of an expected failure", () => {
    const error = new ConvexError({ code: "INVALID_ARGUMENT", message: "Too long", field: "name" });
    expect(appErrorFrom(error)).toEqual({ code: "INVALID_ARGUMENT", message: "Too long", field: "name" });
  });

  it("returns null for anything else", () => {
    expect(appErrorFrom(new Error("x"))).toBeNull();
  });
});
