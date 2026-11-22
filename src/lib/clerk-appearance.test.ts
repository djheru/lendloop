import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { clerkAppearance, clerkLocalization } from "./clerk-appearance";

const WHITE = "#ffffff";

/** The colour tokens of the design system, read from the stylesheet. */
const tokenColors = (): Set<string> => {
  const css = readFileSync("src/app/globals.css", "utf8");
  return new Set([...css.matchAll(/--color-[a-z-]+:\s*(#[0-9a-f]{6})/g)].map((match) => match[1]));
};

describe("clerkAppearance", () => {
  it("uses only colours of the design system, so the sign-in screens match the app", () => {
    const tokens = tokenColors();
    const colors = Object.entries(clerkAppearance.variables)
      .filter(([name]) => name.startsWith("color"))
      .map(([, value]) => value);

    expect(tokens.size).toBeGreaterThan(8);
    expect(colors.length).toBeGreaterThan(5);
    for (const color of colors) {
      expect(color === WHITE || tokens.has(color), `${color} is not a design token`).toBe(true);
    }
  });

  it("uses the text typeface of the app", () => {
    expect(clerkAppearance.variables.fontFamily).toContain("--font-libre-franklin");
  });
});

describe("clerkLocalization", () => {
  it("names LendLoop on the sign-in and sign-up forms, whatever the Clerk application is called", () => {
    expect(clerkLocalization.signIn.start.title).toBe("Sign in to LendLoop");
    expect(clerkLocalization.signUp.start.title).toBe("Join LendLoop");
  });
});
