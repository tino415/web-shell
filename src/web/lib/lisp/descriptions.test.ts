import { describe, expect, it } from "vitest";
import { createInterpreter } from "./interpreter";

describe("function descriptions", () => {
  it("describes a defun with expression parameters", async () => {
    const interpreter = createInterpreter();
    const source =
      '(defun join-words (a b &optional c &rest more) "Join the words." (list a b c more))';
    await interpreter.evaluateSource(source, "init.el");
    expect(interpreter.describeFunction("join-words")).toEqual({
      name: "join-words",
      kind: "function",
      doc: "Join the words.",
      native: false,
      parameters: [
        { name: "a", kind: "expression" },
        { name: "b", kind: "expression" },
        { name: "c", kind: "expression", optional: true },
        { name: "more", kind: "expression", rest: true },
      ],
      definedAt: { origin: "init.el", start: 0, end: source.length },
    });
  });

  it("describes a defcommand with each parameter form", async () => {
    const interpreter = createInterpreter();
    await interpreter.evaluateSource(
      `(defcommand rename-file-to (new-name (target file) (count number "How many: ")
                                 (style choice "Style: " "short" "long") &optional (verbose boolean))
         "Rename a file."
         :category "Files"
         :button "Rename"
         (list new-name target count style verbose))`,
      "init.el",
    );
    expect(interpreter.describeFunction("rename-file-to")).toMatchObject({
      name: "rename-file-to",
      kind: "command",
      doc: "Rename a file.",
      button: "Rename",
      category: "Files",
      native: false,
      parameters: [
        { name: "new-name", kind: "string", prompt: "New name: " },
        { name: "target", kind: "file", prompt: "Target: " },
        { name: "count", kind: "number", prompt: "How many: " },
        { name: "style", kind: "choice", prompt: "Style: ", choices: ["short", "long"] },
        { name: "verbose", kind: "boolean", prompt: "Verbose: ", optional: true },
      ],
    });
    expect(
      await interpreter.evaluateSource('(rename-file-to "b" "/a" 2 "long")', "t.el"),
    ).toMatchObject({
      car: "b",
    });
  });

  it("rejects an unknown parameter kind", async () => {
    await expect(
      createInterpreter().evaluateSource("(defcommand c ((x colour)) 1)", "t.el"),
    ).rejects.toMatchObject({ condition: "error", message: "Unknown parameter kind: colour" });
  });

  it("describes a defmacro", async () => {
    const interpreter = createInterpreter();
    await interpreter.evaluateSource("(defmacro twice (form) `(progn ,form ,form))", "t.el");
    expect(interpreter.describeFunction("twice")).toMatchObject({
      kind: "macro",
      doc: "",
      native: false,
    });
  });

  it("describes natives as functions or, when interactive, commands", () => {
    const interpreter = createInterpreter();
    interpreter.defineFunction({
      name: "open-file",
      doc: "Open a file.",
      parameters: [{ name: "file", kind: "file", prompt: "Open file: " }],
      interactive: true,
      button: "Open",
      category: "Files",
      run: () => null,
    });
    interpreter.defineFunction({
      name: "point",
      doc: "Cursor offset.",
      parameters: [],
      run: () => 0,
    });
    expect(interpreter.describeFunction("open-file")).toEqual({
      name: "open-file",
      kind: "command",
      doc: "Open a file.",
      parameters: [{ name: "file", kind: "file", prompt: "Open file: " }],
      button: "Open",
      category: "Files",
      native: true,
    });
    expect(interpreter.describeFunction("point")).toMatchObject({ kind: "function", native: true });
    expect(interpreter.describeFunction("unknown")).toBeUndefined();
  });

  it("describes the core library with categories", () => {
    const descriptions = createInterpreter().describeFunctions();
    expect(descriptions.find((description) => description.name === "mapcar")).toEqual({
      name: "mapcar",
      kind: "function",
      doc: "Return the list of FUNCTION applied to each element of SEQUENCE.",
      parameters: [
        { name: "function", kind: "expression" },
        { name: "sequence", kind: "expression" },
      ],
      category: "Lists",
      native: true,
    });
    const library = descriptions.filter((description) => description.kind === "function");
    for (const description of library) {
      expect(description.doc, description.name).toMatch(/\S/);
      expect(["Lists", "Strings", "Numbers", "Logic", "Functions"], description.name).toContain(
        description.category,
      );
    }
    expect(descriptions.map((description) => description.name)).not.toContain("message");
  });
});
