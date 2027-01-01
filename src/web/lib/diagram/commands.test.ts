import { describe, expect, it } from "vitest";
import { intern } from "../lisp";
import { defineDiagramCommands } from "./commands";
import { spanKey } from "./diagram";
import { diagramController } from "./diagram-controller.svelte";
import { fakeEditor, type FakeEditor } from "./fake-editor.svelte";
import type { DiagramStyle } from "./style";

function drawn(source: string, { view = "diagram", style }: Looks = {}): FakeEditor {
  const fake = fakeEditor(source, view);
  fake.styles.saved = style;
  defineDiagramCommands(fake.editor, fake.styles);
  return fake;
}

interface Looks {
  view?: string;
  style?: DiagramStyle;
}

function call(fake: FakeEditor, command: string): Promise<unknown> {
  return fake.editor.lisp.call(command, []);
}

const looks = ({ buffer }: FakeEditor) => [buffer.view, buffer.mode];

describe("the way into a diagram and back", () => {
  it.each([
    ["lisp-mode", "diagram-mode"],
    ["init-file-mode", "init-diagram-mode"],
  ])("leads from %s to %s and back", async (textMode, diagramMode) => {
    const fake = drawn('(message "hi")', { view: "text" });
    fake.buffer.mode = textMode;
    await call(fake, "diagram-show");
    expect(looks(fake)).toEqual(["diagram", diagramMode]);
    await call(fake, "diagram-show-text");
    expect(looks(fake)).toEqual(["text", textMode]);
  });

  it("is refused for a file that is not Lisp", async () => {
    const fake = drawn("# notes", { view: "text" });
    fake.buffer.mode = "markdown-mode";
    await expect(call(fake, "diagram-show")).rejects.toMatchObject({
      condition: "user-error",
      message: "Only a Lisp file opens as a diagram",
    });
    expect(looks(fake)).toEqual(["text", "markdown-mode"]);
  });

  it("is refused for a buffer that holds no text", async () => {
    const fake = drawn("");
    Object.assign(fake.buffer, { content: null });
    for (const command of ["diagram-show", "diagram-show-text"])
      await expect(call(fake, command)).rejects.toMatchObject({ condition: "user-error" });
  });

  it("shows the text of a diagram whose mode was changed", async () => {
    const fake = drawn("(a)");
    fake.buffer.mode = "text-mode";
    await call(fake, "diagram-show-text");
    expect(looks(fake)).toEqual(["text", "text-mode"]);
  });

  it("draws a text whose mode is that of a diagram", async () => {
    const fake = drawn("(a)", { view: "text" });
    fake.buffer.mode = "diagram-mode";
    await call(fake, "diagram-show");
    expect(looks(fake)).toEqual(["diagram", "diagram-mode"]);
  });
});

describe("the diagram commands", () => {
  it("stand under a category of their own", () => {
    const { lisp } = drawn("").editor;
    const commands = lisp.describeFunctions().filter(({ name }) => name.startsWith("diagram-"));
    expect(commands).toHaveLength(11);
    expect(commands.find(({ name }) => name === "diagram-add")?.label).toBe("Add");
    expect(new Set(commands.map(({ category }) => category))).toEqual(new Set(["Diagram"]));
  });

  it("work in a diagram only", async () => {
    const fake = drawn("(a)", { view: "text" });
    await expect(call(fake, "diagram-next-step")).rejects.toThrow("Not in a diagram");
  });

  it("select and move steps", async () => {
    const fake = drawn("(defun f ()\n  (a)\n  (b))");
    await call(fake, "diagram-next-step");
    await call(fake, "diagram-move-step-down");
    expect(fake.text.text()).toBe("(defun f ()\n  (b)\n  (a))");
    await call(fake, "diagram-move-step-up");
    expect(fake.text.text()).toBe("(defun f ()\n  (a)\n  (b))");
  });

  it.each(["edit-step", "delete-step", "move-step-up", "move-step-down", "toggle-fold"])(
    "ask for a step in diagram-%s while a command is selected",
    async (command) => {
      const fake = drawn("(defun f ()\n  (a))");
      const controller = diagramController(fake.editor, fake.buffer);
      controller.select(controller.projection.diagram.definitions[0]);
      await expect(call(fake, `diagram-${command}`)).rejects.toThrow("Select a step first");
    },
  );

  it("fold and unfold the selected step in the tree", async () => {
    const fake = drawn("(defun f ()\n  (when t\n    (a)))", { style: "tree" });
    const controller = diagramController(fake.editor, fake.buffer);
    await call(fake, "diagram-next-step");
    const key = spanKey(controller.selectedStep!);
    await call(fake, "diagram-toggle-fold");
    expect(controller.folded[key]).toBe(true);
    await call(fake, "diagram-toggle-fold");
    expect(controller.folded[key]).toBe(false);
  });

  it.each(["flow", "blocks"] as const)("fold nothing in the %s", async (style) => {
    const fake = drawn("(defun f ()\n  (when t\n    (a)))", { style });
    const controller = diagramController(fake.editor, fake.buffer);
    await call(fake, "diagram-next-step");
    await expect(call(fake, "diagram-toggle-fold")).rejects.toMatchObject({
      condition: "user-error",
      message: "Only the tree folds",
    });
    expect(controller.folded).toEqual({});
  });
});

describe("the diagram style", () => {
  const styleOf = (fake: FakeEditor) => fake.editor.lisp.variable("diagram-style");

  it("is flow when nothing sets it", () => {
    expect(styleOf(drawn(""))).toBe(intern("flow"));
  });

  it("starts as the stored style", () => {
    expect(styleOf(drawn("", { style: "tree" }))).toBe(intern("tree"));
  });

  it("cycles through the styles, says the new one and stores it", async () => {
    const fake = drawn("(defun f ()\n  (a))");
    await call(fake, "diagram-cycle-style");
    expect(styleOf(fake)).toBe(intern("blocks"));
    expect(fake.styles.saved).toBe("blocks");
    await call(fake, "diagram-cycle-style");
    await call(fake, "diagram-cycle-style");
    expect(styleOf(fake)).toBe(intern("flow"));
    expect(fake.messages).toEqual([
      "Diagram style: blocks",
      "Diagram style: tree",
      "Diagram style: flow",
    ]);
    expect(fake.styles.saved).toBe("flow");
  });

  it("cycles on from a style an evaluation set", async () => {
    const fake = drawn("");
    await fake.editor.lisp.evaluateSource("(setq diagram-style 'tree)", "test");
    await call(fake, "diagram-cycle-style");
    expect(fake.messages).toEqual(["Diagram style: flow"]);
  });
});
