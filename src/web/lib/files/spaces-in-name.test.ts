import { describe, expect, it } from "vitest";
import { partsOfName } from "./spaces-in-name";

const marked = (name: string) =>
  partsOfName(name)
    .map(({ text, easilyMissed }) => (easilyMissed ? `[${text}]` : text))
    .join("");

describe("partsOfName", () => {
  it.each([
    ["plain.txt", "plain.txt"],
    ["one space", "one space"],
    ["two  spaces", "two[  ]spaces"],
    [" at the start", "[ ]at the start"],
    ["at the end ", "at the end[ ]"],
    [" ", "[ ]"],
    ["line\nbreak", "line[↵]break"],
    ["a tab\there", "a tab[⇥]here"],
    ["dos\r\nline", "dos[␍↵]line"],
    ["zero\u200bwidth", "zero[·]width"],
    ["\ufeffmark", "[·]mark"],
    ["no-break space", "no-break[ ]space"],
  ])("%j shows as %j", (name, shown) => {
    expect(marked(name)).toBe(shown);
  });
});
