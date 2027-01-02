import { beforeEach, describe, expect, it } from "vitest";
import { startEditor, type Editor } from "../kernel";
import { answer, MemorySession, minibufferOpens, settle } from "../kernel/test-support";
import { textFeature } from "../text";
import { createFakeMachine, type FakeMachine } from "../text/fake-machine";
import { writeFile } from "../text/file-commands";
import type { TextBuffer } from "../text/text-buffer.svelte";
import { createTextBuffer } from "../text/text-buffers";
import { diagramController } from "./diagram-controller.svelte";
import { MemoryStyleStore } from "./fake-editor.svelte";
import { firstStepsIn } from "./first-steps-variable.svelte";
import { diagramFeature } from "./index";
import { stepsInOrder } from "./walk";

let server: FakeMachine;
let editor: Editor;

beforeEach(async () => {
  server = createFakeMachine();
  editor = await startEditor({ session: new MemorySession() }, [
    textFeature({ machine: server.machine }),
    diagramFeature({ styles: new MemoryStyleStore() }),
  ]);
  await editor.load("(defun ding () nil)", "test");
});

async function open(text: string, point = 0, mode = "lisp-mode") {
  const buffer = await createTextBuffer(editor, { name: "mine.lisp", text, point, mode });
  editor.show(buffer);
  return buffer;
}

const textOnScreen = () => editor.current!.content as TextBuffer;
const controller = () => diagramController(editor, editor.current!);

describe("a buffer shown as a diagram and back", () => {
  it("evaluates nothing of its text", async () => {
    await open("(setq diagram-ran t)\n(defun f ()\n  (setq diagram-ran t))\n");
    await editor.runCommand("show-as-diagram");
    expect(editor.current).toMatchObject({ view: "diagram", mode: "diagram-mode" });
    const [definition] = controller().projection.diagram.definitions;
    controller().select(definition);
    const adding = controller().add();
    await answer(editor, "ding");
    await adding;
    expect(textOnScreen().text()).toBe(
      "(setq diagram-ran t)\n(defun f ()\n  (setq diagram-ran t)\n  (ding))\n",
    );
    await editor.runCommand("show-as-text");
    expect(editor.current).toMatchObject({ view: "text", mode: "lisp-mode" });
    expect(editor.lisp.isBound("diagram-ran")).toBe(false);
  });

  it("calls no function a loaded file may have redefined", async () => {
    await open("(defun f ()\n  (one)\n  (two))\n", 16);
    await editor.load(
      `(defun point () (setq point-called t) 1)
       (defun goto-char (place) (setq goto-char-called t) nil)`,
      "init.lisp",
    );
    await editor.runCommand("show-as-diagram");
    expect(controller().selectedStep?.head).toBe("one");
    await editor.runCommand("select-next-step");
    await editor.runCommand("show-as-text");
    expect(editor.lisp.isBound("point-called")).toBe(false);
    expect(editor.lisp.isBound("goto-char-called")).toBe(false);
    expect(textOnScreen().text().slice(textOnScreen().point)).toBe("(two))\n");
  });

  it("takes no letter of the key row into its text", async () => {
    await open("(one)");
    await editor.runCommand("show-as-diagram");
    await editor.keys.pressFromButton("z");
    await settle();
    expect(textOnScreen().text()).toBe("(one)");
  });

  it("takes an edit back with Undo", async () => {
    await open("(defun f ()\n  (one))\n", 16);
    await editor.runCommand("show-as-diagram");
    await editor.runCommand("delete-step");
    expect(textOnScreen().text()).not.toContain("(one)");
    await editor.runCommand("undo");
    expect(textOnScreen().text()).toBe("(defun f ()\n  (one))\n");
  });

  it.each([
    ["/srv/notes.txt", "text-mode"],
    ["/srv/other.lisp", "lisp-mode"],
  ])("shows as text once it is saved as %s", async (path, mode) => {
    const buffer = await open("(one)");
    await editor.runCommand("show-as-diagram");
    server.answer("/api/files/stat", () => ({}));
    server.answer("/api/files/write", () => ({ path, modifiedMs: 1 }));
    const target = { editor, buffer, text: textOnScreen() };
    await writeFile({ editor, machine: server.machine }, target, path);
    expect(buffer).toMatchObject({ path, view: "text", mode });
  });
});

describe("the variable diagram-first-steps", () => {
  it("says which functions Add offers first inside a command, and may be set", async () => {
    const own = await startEditor({ session: new MemorySession() }, [
      textFeature({ machine: server.machine }),
      diagramFeature({ styles: new MemoryStyleStore(), firstSteps: ["upcase", "concat"] }),
    ]);
    const described = own.lisp.describeVariables();
    expect(described.find(({ name }) => name === "diagram-first-steps")?.doc).toBe(
      "The functions Add offers first inside a command.",
    );
    expect(firstStepsIn(own)).toEqual(["upcase", "concat"]);
    await own.load("(setq diagram-first-steps '(point))", "test");
    expect(firstStepsIn(own)).toEqual(["point"]);
  });
});

describe("the rows of the Lisp modes", () => {
  it.each(["lisp-mode", "init-file-mode"])("start with Diagram in %s", (mode) => {
    expect(editor.modeNamed(mode)?.touchRow[0]).toEqual({ command: "show-as-diagram" });
  });
});

describe("what the file defines", () => {
  it("offers the choices of its text to a new step", async () => {
    await open(`(defcommand paint ((color choice "Color: " "red" "blue"))
  (ding))

(defun f ()
  (ding))
`);
    await editor.runCommand("show-as-diagram");
    controller().select(controller().projection.diagram.definitions[1]);
    const adding = controller().add();
    await answer(editor, "paint");
    await settle();
    await minibufferOpens(editor);
    expect(editor.minibuffer.active?.prompt).toBe("Color: ");
    expect(editor.minibuffer.active?.candidates.map(({ value }) => value)).toEqual(["red", "blue"]);
    await answer(editor, "blue");
    await adding;
    expect(textOnScreen().text()).toContain('(defun f ()\n  (ding)\n  (paint "blue"))');
  });

  it("is drawn with its new parameters before any Load", async () => {
    await editor.load("(defcommand greet ((who string)) (message who))", "init.lisp");
    await open('(defcommand greet ((name string) (times number))\n  (ding))\n(greet "you" 2)\n');
    await editor.runCommand("show-as-diagram");
    const call = stepsInOrder(controller().projection.diagram, () => []).at(-1)!;
    expect(call.slots.map(({ parameter }) => parameter?.name)).toEqual(["name", "times"]);
  });
});
