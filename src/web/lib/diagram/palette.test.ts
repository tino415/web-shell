import { describe, expect, it } from "vitest";
import { intern, type FunctionDescription } from "../lisp";
import { palette, paletteCandidates } from "./palette";
import { slotTextFor } from "./slot-text";
import { callTemplate } from "./template";

function described(
  name: string,
  kind: FunctionDescription["kind"],
  extra: Partial<FunctionDescription> = {},
): FunctionDescription {
  return { name, kind, doc: "", parameters: [], native: true, ...extra };
}

const DESCRIPTIONS = [
  described("concat", "function", { category: "Strings", doc: "Join strings." }),
  described("upcase", "function", { category: "Strings" }),
  described("save-buffer", "command", {
    category: "Files",
    label: "Save",
    doc: "Save the buffer.",
  }),
  described("find-file", "command", { category: "Files", label: "Open" }),
  described("buffer-file", "function", { category: "Files" }),
  described("when", "special-form"),
  described("rename-here", "command", { category: "Strings" }),
];

describe("the palette", () => {
  it("groups by category with the commands first", () => {
    expect(
      palette(DESCRIPTIONS).map((group) => [
        group.category,
        group.entries.map((entry) => entry.name),
      ]),
    ).toEqual([
      ["Files", ["find-file", "save-buffer", "buffer-file"]],
      ["Strings", ["rename-here", "concat", "upcase"]],
    ]);
  });

  it("searches the name, the label and the doc", () => {
    expect(paletteCandidates(DESCRIPTIONS, "open").map((candidate) => candidate.value)).toEqual([
      "find-file",
    ]);
    expect(paletteCandidates(DESCRIPTIONS, "join").map((candidate) => candidate.value)).toEqual([
      "concat",
    ]);
    expect(paletteCandidates(DESCRIPTIONS, "upc")[0]).toEqual({
      value: "upcase",
      label: "upcase",
      detail: "Strings",
    });
  });

  it("says This file before the doc of what the file defines", () => {
    const own = described("greet", "command", { label: "Greet", doc: "Say hello.\nLoudly." });
    expect(paletteCandidates(DESCRIPTIONS, "greet", [own])).toEqual([
      { value: "greet", label: "Greet", detail: "This file · Say hello." },
    ]);
  });

  it("lists a name once that the app describes too", () => {
    const own = described("upcase", "function", { doc: "Mine." });
    expect(paletteCandidates(DESCRIPTIONS, "upcase", [own])).toEqual([
      { value: "upcase", label: "upcase", detail: "This file · Mine." },
    ]);
  });
});

describe("the call template", () => {
  it("puts a placeholder for each required parameter by kind", () => {
    expect(
      callTemplate(
        described("copy", "function", {
          parameters: [
            { name: "from", kind: "file" },
            { name: "count", kind: "number" },
            { name: "then", kind: "command" },
            { name: "extra", kind: "string", optional: true },
            { name: "more", kind: "string", rest: true },
          ],
        }),
      ),
    ).toBe('(copy "" 0 nil)');
  });
});

describe("the text of a slot from a value", () => {
  it("prints each kind as the Lisp reads it", () => {
    expect(slotTextFor('say "hi"', "string")).toBe('"say \\"hi\\""');
    expect(slotTextFor("/tmp/a b", "file")).toBe('"/tmp/a b"');
    expect(slotTextFor(3, "number")).toBe("3");
    expect(slotTextFor(intern("save-buffer"), "command")).toBe("'save-buffer");
    expect(slotTextFor("fill-column", "variable")).toBe("'fill-column");
    expect(slotTextFor("(+ 1 2)", "expression")).toBe("(+ 1 2)");
  });
});
