import { describe, expect, it } from "vitest";
import { parseAuthorizedParties } from "./authorized-parties";

describe("parseAuthorizedParties", () => {
  it.each([undefined, "", "  ", " , "])(
    "returns no list for %j, so local development needs no setup",
    (raw) => {
      expect(parseAuthorizedParties(raw)).toBeUndefined();
    },
  );

  it("reads one origin", () => {
    expect(parseAuthorizedParties("https://www.lendloop.app")).toEqual(["https://www.lendloop.app"]);
  });

  it("reads several origins and ignores the spaces around them", () => {
    expect(parseAuthorizedParties(" https://www.lendloop.app , http://localhost:3000 ")).toEqual([
      "https://www.lendloop.app",
      "http://localhost:3000",
    ]);
  });

  it.each([
    ["a final slash", "https://www.lendloop.app/"],
    ["a path", "https://www.lendloop.app/browse"],
    ["no scheme", "www.lendloop.app"],
    ["capital letters, which no browser sends", "https://WWW.lendloop.app"],
  ])("stops for a value with %s, because a wrong value signs every member out", (_label, raw) => {
    expect(() => parseAuthorizedParties(raw)).toThrow(/is not an origin/);
  });

  it("names the wrong value, and only that one", () => {
    expect(() => parseAuthorizedParties("https://www.lendloop.app, lendloop.app")).toThrow(
      'the value "lendloop.app"',
    );
  });
});
