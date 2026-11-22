import { describe, expect, it } from "vitest";
import {
  isToolCategory,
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
