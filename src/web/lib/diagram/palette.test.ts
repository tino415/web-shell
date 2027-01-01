import { describe, expect, it } from "vitest";
import { intern, type FunctionDescription } from "../lisp";
import { palette, paletteCandidates, type ThingsToAdd } from "./palette";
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

const OUTSIDE: ThingsToAdd = { place: "outside", described: DESCRIPTIONS };

function valuesFor(query: string): string[] {
  return paletteCandidates(OUTSIDE, query).map(({ value }) => value);
}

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
    expect(valuesFor("open")).toEqual(["find-file"]);
    expect(valuesFor("join")).toEqual(["concat"]);
    expect(paletteCandidates(OUTSIDE, "upc")).toEqual([
      { value: "upcase", label: "upcase", detail: "Strings" },
    ]);
  });

  it("says This file before the doc of what the file defines", () => {
    const own = described("greet", "command", { label: "Greet", doc: "Say hello.\nLoudly." });
    expect(paletteCandidates({ ...OUTSIDE, ofTheFile: [own] }, "greet")).toEqual([
      { value: "greet", label: "Greet", detail: "This file · Say hello." },
    ]);
  });

  it("lists a name once that the app describes too", () => {
    const own = described("upcase", "function", { doc: "Mine." });
    expect(paletteCandidates({ ...OUTSIDE, ofTheFile: [own] }, "upcase")).toEqual([
      { value: "upcase", label: "upcase", detail: "This file · Mine." },
    ]);
  });
});

describe("the rows that are no function", () => {
  const AS_THE_LIST = [
    "find-file",
    "save-buffer",
    "buffer-file",
    "rename-here",
    "concat",
    "upcase",
  ];

  it("have words of their own", () => {
    const inside = paletteCandidates({ ...OUTSIDE, place: "inside" }, "");
    expect(inside.slice(0, 3)).toEqual([
      {
        value: "when",
        label: "Only when…",
        detail: "when · Steps that run only when a condition holds",
      },
      {
        value: "if",
        label: "Either… or…",
        detail: "if · Steps for when it holds, and steps for when not",
      },
      {
        value: "defcommand",
        label: "New command",
        detail: "A command of your own, with a name and steps",
      },
    ]);
  });

  it.each(["condition", "name", "steps"])("are not found by %j in what they say", (query) => {
    const inside = paletteCandidates({ ...OUTSIDE, place: "inside" }, query);
    expect(inside.map(({ value }) => value)).not.toContain("when");
    expect(inside.map(({ value }) => value)).not.toContain("if");
    expect(inside.map(({ value }) => value)).not.toContain("defcommand");
  });

  it("start the list outside with New command alone", () => {
    expect(valuesFor("")).toEqual(["defcommand", ...AS_THE_LIST]);
  });

  it("follow the first steps inside, which the list does not repeat", () => {
    const things: ThingsToAdd = {
      ...OUTSIDE,
      place: "inside",
      firstSteps: ["upcase", "unknown", "save-buffer"],
    };
    expect(paletteCandidates(things, "").map(({ value }) => value)).toEqual([
      "upcase",
      "save-buffer",
      "when",
      "if",
      "defcommand",
      "find-file",
      "buffer-file",
      "rename-here",
      "concat",
    ]);
  });

  it("are all there is where no step fits", () => {
    const things: ThingsToAdd = { ...OUTSIDE, place: "no step fits" };
    expect(paletteCandidates(things, "").map(({ value }) => value)).toEqual(["defcommand"]);
    expect(paletteCandidates(things, "upcase")).toEqual([]);
  });

  it.each([
    ["only when", "when"],
    ["Only when...", "when"],
    ["either or", "if"],
    ["either… or", "if"],
    ["new com", "defcommand"],
    ["defcommand", "defcommand"],
  ])("are found by %j", (query, value) => {
    const [first] = paletteCandidates({ ...OUTSIDE, place: "inside" }, query);
    expect(first?.value).toBe(value);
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
