import { describe, expect, test } from "vitest";
import { keyAction } from "./type-keys";

const press = (key: string, modifiers: Partial<KeyboardEvent> = {}) => ({
  key,
  shiftKey: false,
  ctrlKey: false,
  altKey: false,
  metaKey: false,
  isComposing: false,
  ...modifiers,
});

describe("keyAction", () => {
  test.each([
    ["Tab", {}, "complete"],
    ["Tab", { shiftKey: true }, "complete-back"],
    ["Enter", {}, "run"],
    ["ArrowUp", {}, "older"],
    ["ArrowDown", {}, "newer"],
    ["Escape", {}, "close-menu"],
    ["r", { ctrlKey: true }, "search-history"],
    ["R", { ctrlKey: true, shiftKey: true }, "search-history"],
  ])("%s %j is %s", (key, modifiers, action) => {
    expect(keyAction(press(key, modifiers), "git ")).toBe(action);
  });

  test("other keys are left to the field", () => {
    expect(keyAction(press("a"), "git ")).toBeNull();
    expect(keyAction(press("ArrowLeft"), "git ")).toBeNull();
    expect(keyAction(press("c", { ctrlKey: true }), "git ")).toBeNull();
  });

  test("Tab on an empty line moves the focus on", () => {
    expect(keyAction(press("Tab"), "")).toBeNull();
  });

  test("keys during an input method composition are left alone", () => {
    expect(keyAction(press("Enter", { isComposing: true }), "git ")).toBeNull();
  });
});
