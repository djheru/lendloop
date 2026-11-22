import { describe, expect, it } from "vitest";
import {
  isToolCategory,
  looksLikeLink,
  isToolCondition,
  TOOL_CATEGORIES,
  TOOL_CATEGORY_LABELS,
  TOOL_CONDITIONS,
  TOOL_CONDITION_LABELS,
} from "./catalog";

describe("the tool catalog", () => {
  it("has a label for every category and condition", () => {
    for (const category of TOOL_CATEGORIES) expect(TOOL_CATEGORY_LABELS[category]).toBeTruthy();
    for (const condition of TOOL_CONDITIONS) expect(TOOL_CONDITION_LABELS[condition]).toBeTruthy();
  });

  it("recognizes its own values and nothing else", () => {
    expect(isToolCategory("garden")).toBe(true);
    expect(isToolCategory("weapons")).toBe(false);
    expect(isToolCondition("good")).toBe(true);
    expect(isToolCondition("broken")).toBe(false);
  });
});

describe("looksLikeLink", () => {
  it.each([
    "Cordless drill",
    "3/8 inch socket set",
    "18 V. drill",
    "Model 2.5 saw",
    "No. 4 plane",
    "Black & Decker",
    "St. Louis ladder",
  ])("accepts the tool name %j", (name) => {
    expect(looksLikeLink(name)).toBe(false);
  });

  it.each([
    "Verify at https://evil.example",
    "see evil.example now",
    "www.evil",
    "write to a@b",
    "EVIL.COM drill",
  ])("flags %j, which a mail program would turn into a link or an address", (name) => {
    expect(looksLikeLink(name)).toBe(true);
  });
});
