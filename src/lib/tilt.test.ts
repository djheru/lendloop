import { describe, expect, it } from "vitest";
import { tiltFor } from "./tilt";

describe("tiltFor", () => {
  it("gives the same angle for the same text", () => {
    expect(tiltFor("Cordless drill")).toBe(tiltFor("Cordless drill"));
  });

  it("stays within a small angle", () => {
    for (const seed of [
      "",
      "a",
      "Cordless drill",
      "Step ladder",
      "Tent",
      "z".repeat(200),
      "Whisk & bowl 2",
    ]) {
      expect(Math.abs(tiltFor(seed))).toBeLessThanOrEqual(1.8);
    }
  });

  it("gives different tags different angles", () => {
    const angles = new Set(
      ["Cordless drill", "Step ladder", "Tent", "Stand mixer", "Hedge trimmer"].map(tiltFor),
    );
    expect(angles.size).toBeGreaterThan(3);
  });
});
