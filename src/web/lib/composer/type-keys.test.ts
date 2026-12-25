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

const caretIn = (textWithCaret: string) => {
  const caret = textWithCaret.indexOf("|");
  return { value: textWithCaret.replace("|", ""), selectionStart: caret, selectionEnd: caret };
};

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
    expect(keyAction(press(key, modifiers), caretIn("git |"))).toBe(action);
  });

  test.each([
    ["ArrowUp", "one|\ntwo\nthree", "older"],
    ["ArrowUp", "one\n|two\nthree", null],
    ["ArrowUp", "one\ntwo\nthree|", null],
    ["ArrowDown", "one|\ntwo\nthree", null],
    ["ArrowDown", "one\ntwo|\nthree", null],
    ["ArrowDown", "one\ntwo\n|three", "newer"],
  ])("%s with the caret in %j is %s", (key, text, action) => {
    expect(keyAction(press(key), caretIn(text))).toBe(action);
  });

  test("other keys are left to the field", () => {
    expect(keyAction(press("a"), caretIn("git |"))).toBeNull();
    expect(keyAction(press("ArrowLeft"), caretIn("git |"))).toBeNull();
    expect(keyAction(press("c", { ctrlKey: true }), caretIn("git |"))).toBeNull();
  });

  test("Tab on an empty line moves the focus on", () => {
    expect(keyAction(press("Tab"), caretIn("|"))).toBeNull();
  });

  test("keys during an input method composition are left alone", () => {
    expect(keyAction(press("Enter", { isComposing: true }), caretIn("git |"))).toBeNull();
  });
});
