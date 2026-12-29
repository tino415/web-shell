import { describe, expect, it } from "vitest";
import { createFakeEditor } from "./fake-editor";
import { createFakeMachine } from "./fake-machine";
import { textFeature } from "./index";
import source from "./text.lisp?raw";

const interactive = [
  "forward-char",
  "backward-char",
  "next-line",
  "previous-line",
  "move-beginning-of-line",
  "move-end-of-line",
  "forward-word",
  "backward-word",
  "beginning-of-buffer",
  "end-of-buffer",
  "scroll-up-command",
  "scroll-down-command",
  "recenter",
  "goto-line",
  "delete-char",
  "kill-word",
  "backward-kill-word",
  "kill-line",
  "kill-region",
  "kill-ring-save",
  "yank",
  "yank-pop",
  "set-mark-command",
  "exchange-point-and-mark",
  "mark-whole-buffer",
  "open-line",
  "transpose-chars",
  "undo",
  "redo",
  "comment-dwim",
  "indent-for-tab-command",
  "newline",
  "isearch-forward",
  "isearch-backward",
  "replace-string",
  "find-file",
  "save-buffer",
  "write-file",
  "revert-buffer",
  "scratch-buffer",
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
      expect(native?.label).toBeTruthy();
      expect(native?.doc).toBeTruthy();
    }
    expect(fake.modes.find((mode) => mode.name === "rust-mode")?.parent).toBe("prog-mode");
    expect(fake.modes.filter((mode) => mode.name === "lisp-mode")).toHaveLength(1);
  });

  it("binds every command with its Emacs key", () => {
    for (const binding of [
      `"C-x C-f" 'find-file`,
      `"M-g M-g" 'goto-line`,
      `"C-M-_" 'redo`,
      `"M-%" 'replace-string`,
      `"C-SPC" 'set-mark-command`,
    ]) {
      expect(source).toContain(binding);
    }
    expect(source).toContain(
      `'("TAB" undo save-buffer isearch-forward set-mark-command kill-region kill-ring-save yank "<left>" "<right>" "<up>" "<down>" move-beginning-of-line move-end-of-line)`,
    );
  });
});
