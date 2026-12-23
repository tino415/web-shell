import { describe, expect, test } from "vitest";
import { TerminalModes } from "./terminal-modes";

function modesAfter(...output: string[]): TerminalModes {
  const modes = new TerminalModes();
  for (const data of output) modes.feed(data);
  return modes;
}

describe("the restoring sequence", () => {
  test("is empty while every mode is at its default", () => {
    expect(modesAfter("plain text\r\n\x1b[31mred\x1b[0m").restoringSequence()).toBe("");
  });

  test("sets the private modes in force, hides the cursor and switches the keypad", () => {
    const modes = modesAfter(
      "\x1b[?2004h\x1b[?1049h",
      "\x1b[?1h\x1b=",
      "\x1b[?1000;1006h",
      "\x1b[?25l",
    );

    expect(modes.restoringSequence()).toBe("\x1b[?1049;1;1000;1006;2004h\x1b[?25l\x1b=");
  });

  test.each([47, 1047, 1001, 1002, 1003, 1004, 1005])("covers mode %i", (mode) => {
    expect(modesAfter(`\x1b[?${mode}h`).restoringSequence()).toBe(`\x1b[?${mode}h`);
  });

  test("leaves out the modes switched off again", () => {
    const modes = modesAfter("\x1b[?1;2004h\x1b[?1049h", "\x1b[?1l\x1b[?1049l\x1b[?25l\x1b[?25h");

    expect(modes.restoringSequence()).toBe("\x1b[?2004h");
  });

  test("normal keypad mode undoes the application keypad", () => {
    expect(modesAfter("\x1b=", "\x1b>").restoringSequence()).toBe("");
  });

  test("a full reset forgets every mode", () => {
    expect(modesAfter("\x1b[?1049;2004h\x1b[?25l\x1b=", "\x1bc").restoringSequence()).toBe("");
  });

  test("a sequence split across pieces of output still counts", () => {
    expect(modesAfter("\x1b[?10", "49", "h").restoringSequence()).toBe("\x1b[?1049h");
  });

  test.each([
    ["an unrelated private mode", "\x1b[?7h"],
    ["a public mode", "\x1b[4h"],
    ["a mode report request", "\x1b[?1049$p"],
    ["mode text inside a title", "\x1b]0;[?1049h\x07"],
    ["a cancelled sequence", "\x1b[?10\x1849h"],
  ])("ignores %s", (_, output) => {
    expect(modesAfter(output).restoringSequence()).toBe("");
  });
});

describe("the boundary", () => {
  test("is never inside an escape sequence", () => {
    const modes = new TerminalModes();

    expect(modes.feedPastBoundary("ab\x1b[?1049hcd", 3)).toBe(10);
    expect(modes.atBoundary).toBe(true);
  });

  test("stays at the minimum when it lands in text", () => {
    expect(new TerminalModes().feedPastBoundary("abcdef", 3)).toBe(3);
  });

  test("is never between the halves of a character outside the basic plane", () => {
    expect(new TerminalModes().feedPastBoundary("a\u{1F600}b", 2)).toBe(3);
  });

  test("waits for the end of a title, terminated by bell or string terminator", () => {
    const modes = new TerminalModes();

    expect(modes.feedPastBoundary("\x1b]0;long title\x07x", 2)).toBe(15);
    expect(modes.feedPastBoundary("\x1b]0;t\x1b\\x", 1)).toBe(7);
  });

  test("an unfinished sequence takes the whole piece and is not a boundary", () => {
    const modes = new TerminalModes();

    expect(modes.feedPastBoundary("x\x1b[?10", 2)).toBe(6);
    expect(modes.atBoundary).toBe(false);
    expect(modes.feedPastBoundary("49hyy", 0)).toBe(3);
  });
});
