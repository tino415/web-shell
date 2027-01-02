import { describe, expect, it } from "vitest";
import { createFakeEditor } from "./fake-editor";
import { createFakeMachine } from "./fake-machine";
import { textFeature } from "./index";
import source from "./text.lisp?raw";

const interactive = [
  "move-right",
  "move-left",
  "move-down",
  "move-up",
  "move-to-line-start",
  "move-to-line-end",
  "move-to-next-word",
  "move-to-previous-word",
  "move-to-top",
  "move-to-bottom",
  "move-to-next-page",
  "move-to-previous-page",
  "center-view",
  "move-to-line",
  "delete-character",
  "cut-word",
  "cut-word-back",
  "cut-to-line-end",
  "cut",
  "copy",
  "paste",
  "paste-older",
  "set-mark",
  "swap-cursor-and-mark",
  "select-all",
  "insert-newline-after",
  "swap-characters",
  "undo",
  "redo",
  "toggle-comment",
  "indent",
  "insert-newline",
  "search",
  "search-back",
  "replace",
  "open-file",
  "save",
  "save-as",
  "save-buffers",
  "revert",
  "open-scratch",
];

describe("textFeature", () => {
  it("registers the kind, the commands, the language modes and loads text.lisp", async () => {
    const fake = createFakeEditor();
    fake.modes.push({ name: "lisp-mode", touchRow: [{ command: "eval-last-sexp" }] });
    const feature = textFeature({ machine: createFakeMachine().machine });
    await feature.install(fake.editor);
    expect(feature.views?.text).toBeDefined();
    expect(fake.kinds.map((kind) => kind.kind)).toEqual(["text"]);
    expect(fake.loaded).toEqual(["text.lisp"]);
    for (const name of interactive) {
      const native = fake.natives.get(name);
      expect(native, name).toMatchObject({ interactive: true });
      expect(["Editing", "Search", "Files"]).toContain(native?.category);
      expect(native?.doc).toBeTruthy();
    }
    expect(fake.modes.find((mode) => mode.name === "rust-mode")?.parent).toBe("prog-mode");
    expect(fake.modes.filter((mode) => mode.name === "lisp-mode")).toHaveLength(1);
  });

  it("binds every command with its Emacs key", () => {
    for (const binding of [
      `"C-x C-f" 'open-file`,
      `"M-g M-g" 'move-to-line`,
      `"C-M-_" 'redo`,
      `"M-%" 'replace`,
      `"C-SPC" 'set-mark`,
    ]) {
      expect(source).toContain(binding);
    }
    expect(source).toContain(
      `'("TAB" undo save search set-mark cut copy paste "<left>" "<right>" "<up>" "<down>" move-to-line-start move-to-line-end)`,
    );
  });
});
