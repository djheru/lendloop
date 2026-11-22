import { describe, expect, it } from "vitest";
import { isAppErrorData } from "./errors";

describe("isAppErrorData", () => {
  it("accepts the error shape, with or without a field", () => {
    expect(isAppErrorData({ code: "CONFLICT", message: "Taken" })).toBe(true);
    expect(isAppErrorData({ code: "INVALID_ARGUMENT", message: "Too long", field: "name" })).toBe(true);
  });

  it.each([
    null,
    undefined,
    "CONFLICT",
    42,
    {},
    { code: "TEAPOT", message: "x" },
    { code: "CONFLICT" },
    { code: 1, message: "x" },
  ])("rejects %j", (value) => {
    expect(isAppErrorData(value)).toBe(false);
  });
});
