import { describe, expect, test } from "vitest";
import { rangeOfLineText } from "./line-ranges";

function lineOf(...runs: string[]): HTMLElement {
  const line = document.createElement("div");
  for (const text of runs) {
    const run = document.createElement("span");
    run.textContent = text;
    line.append(run);
  }
  return line;
}

describe("rangeOfLineText", () => {
  test("covers a word that lies in one run", () => {
    const line = lineOf("modified:   src/web/main.ts");
    expect(rangeOfLineText(line, 12, 27).toString()).toBe("src/web/main.ts");
  });

  test("covers a word that runs across coloured runs", () => {
    const line = lineOf("at run (", "/srv/app/main.js", ":10", ":15", ")");
    expect(rangeOfLineText(line, 8, 30).toString()).toBe("/srv/app/main.js:10:15");
  });

  test("starts a word at the start of a run in that run", () => {
    const line = lineOf("error ", "TS2304");
    const range = rangeOfLineText(line, 6, 12);
    expect(range.startContainer.nodeValue).toBe("TS2304");
    expect(range.toString()).toBe("TS2304");
  });
});
