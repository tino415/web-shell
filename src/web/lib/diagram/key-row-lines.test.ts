import { describe, expect, it } from "vitest";
import { readSource } from "../lisp";
import { namesOnTheKeyRow, putOnTheKeyRow, takeOffTheKeyRow } from "./key-row-lines";
import { applyPatches } from "./patches";

const GREET = "(defcommand greet ()\n  (beep))\n";
const LINE = "(add-to-list 'touch-row 'greet)";

const put = (source: string) => applyPatches(source, putOnTheKeyRow(readSource(source), "greet"));
const takeOff = (source: string) =>
  applyPatches(source, takeOffTheKeyRow(readSource(source), "greet"));

describe("the line that puts a command on the key row", () => {
  it("is written at the end of the file", () => {
    expect(put(GREET)).toBe(`${GREET}\n${LINE}\n`);
  });

  it("keeps a name with a space in it one name", () => {
    const line = applyPatches("", putOnTheKeyRow(readSource(""), "free memory"));
    expect(line).toBe("(add-to-list 'touch-row 'free\\ memory)\n");
    expect([...namesOnTheKeyRow(readSource(line))]).toEqual(["free memory"]);
  });

  it.each([
    [LINE, ["greet"]],
    ["(add-to-list 'touch-row 'greet t)", ["greet"]],
    [`${LINE}\n(add-to-list 'touch-row 'wave)`, ["greet", "wave"]],
    ["(add-to-list (quote touch-row) 'greet)", []],
    ["(add-to-list 'other 'greet)", []],
    ["(add-to-list 'touch-row greet)", []],
    ['(add-to-list \'touch-row "greet")', []],
    ["(setq touch-row '(greet))", []],
    [`(when t ${LINE})`, []],
  ])("is read from %s", (source, names) => {
    expect([...namesOnTheKeyRow(readSource(source))]).toEqual(names);
  });

  it.each([
    [`${GREET}\n${LINE}\n`, GREET],
    [`${LINE}\n\n${GREET}`, GREET],
    [`${GREET}\n${LINE}\n${LINE}\n`, GREET],
    [`${GREET}\n${LINE}\n\n(beep)\n\n(add-to-list 'touch-row 'greet t)\n`, `${GREET}\n(beep)\n`],
    [
      `${GREET}\n${LINE}\n(add-to-list 'touch-row 'wave)\n`,
      `${GREET}(add-to-list 'touch-row 'wave)\n`,
    ],
    [`; mine\n${LINE}\n`, "; mine\n\n"],
  ])("is taken out of %j wherever it stands", (source, after) => {
    expect(takeOff(source)).toBe(after);
  });
});
