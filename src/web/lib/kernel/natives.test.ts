import { describe, expect, it } from "vitest";
import defaultsSource from "./defaults.lisp?raw";
import { createEditor } from "./start";
import { answer, editorWithBuffers, evaluate, minibufferOpens, settle } from "./test-support";

const kernelFunctions = [
  "current-buffer",
  "buffer-list",
  "get-buffer",
  "buffer-name",
  "buffer-file-name",
  "buffer-kind",
  "buffer-mode",
  "set-mode",
  "buffer-modified-p",
  "set-buffer-modified-p",
  "rename-buffer",
  "buffer-local-value",
  "set-buffer-local",
  "switch-to-buffer",
  "kill-buffer",
  "next-buffer",
  "previous-buffer",
  "kill-new",
  "current-kill",
  "kbd",
  "key-description",
  "make-keymap",
  "define-key",
  "global-set-key",
  "global-unset-key",
  "commandp",
  "call-interactively",
  "keyboard-quit",
  "execute-extended-command",
  "define-mode",
  "add-hook",
  "remove-hook",
  "run-hooks",
  "read-string",
  "completing-read",
  "y-or-n-p",
  "message",
  "describe-key",
  "where-is",
  "eval-expression",
];

const kernelCommands = [
  "switch-to-buffer",
  "kill-buffer",
  "next-buffer",
  "previous-buffer",
  "keyboard-quit",
  "execute-extended-command",
  "describe-key",
  "where-is",
  "eval-expression",
];

async function startedEditor() {
  const { editor } = editorWithBuffers("a");
  await editor.load(defaultsSource, "defaults.lisp");
  return editor;
}

describe("the kernel's natives", () => {
  it("each have a doc, their parameters and a category", () => {
    const editor = createEditor();
    for (const name of kernelFunctions) {
      const description = editor.lisp.describeFunction(name);
      expect(description, name).toBeDefined();
      expect(description!.doc, name).not.toBe("");
      expect(["Buffers", "Keys", "Modes", "Minibuffer", "Help"], name).toContain(
        description!.category,
      );
      expect(Array.isArray(description!.parameters), name).toBe(true);
    }
  });

  it("make the commands commands, each with a short label", async () => {
    const editor = createEditor();
    for (const name of kernelCommands) {
      const description = editor.lisp.describeFunction(name)!;
      expect(description.kind, name).toBe("command");
      expect(description.label?.length, name).toBeGreaterThan(0);
      expect(await evaluate(editor, `(commandp '${name})`), name).toBe(true);
    }
    expect(await evaluate(editor, "(commandp 'buffer-name)")).toBeNull();
    expect(await evaluate(editor, "(commandp 5)")).toBeNull();
  });
});

describe("the help commands", () => {
  it("describe-key reads keys and says the command they run", async () => {
    const editor = await startedEditor();
    editor.globalMap.bind("C-x C-s", "save-buffer");
    editor.keys.pressFromKeyboard("C-h");
    editor.keys.pressFromKeyboard("k");
    await settle();
    expect(editor.echo).toBe("Describe key: ");
    editor.keys.pressFromKeyboard("C-x");
    editor.keys.pressFromKeyboard("C-s");
    await settle();
    expect(editor.echo).toBe("C-x C-s runs save-buffer");
    await editor.runCommand("describe-key", ["C-x q"]);
    expect(editor.echo).toBe("C-x q is undefined");
  });

  it("where-is says the keys of a command", async () => {
    const editor = await startedEditor();
    const first = editor.runCommand("where-is");
    await answer(editor, "execute-extended-command");
    await first;
    expect(editor.echo).toBe("execute-extended-command is on M-x, C-x M-x");
    await evaluate(editor, "(defcommand lonely () nil)");
    const running = editor.runCommand("where-is");
    await answer(editor, "lonely");
    await running;
    expect(editor.echo).toBe("lonely is not on any key");
  });

  it("eval-expression evaluates the text and says the printed value", async () => {
    const editor = await startedEditor();
    editor.keys.pressFromKeyboard("M-:");
    await answer(editor, '(list 1 "two" (quote three))');
    await settle();
    expect(editor.echo).toBe('(1 "two" three)');
  });

  it("execute-extended-command runs the chosen command, reading its parameters", async () => {
    const editor = await startedEditor();
    await evaluate(
      editor,
      '(defvar greeted nil) (defcommand greet ((who string "Who: ")) (setq greeted who))',
    );
    editor.keys.pressFromKeyboard("M-x");
    await minibufferOpens(editor);
    expect(editor.minibuffer.active?.prompt).toBe("M-x ");
    editor.minibuffer.setInput("greet");
    editor.minibuffer.accept();
    await answer(editor, "world");
    await settle();
    expect(await evaluate(editor, "greeted")).toBe("world");
  });
});

describe("a command written in Lisp", () => {
  it("is bound to a key and runs when the key is pressed", async () => {
    const editor = await startedEditor();
    await evaluate(
      editor,
      `(defcommand shout-name ()
         "Say the name of the buffer in capitals."
         :label "Shout" :category "Buffers"
         (message "%s!" (upcase (buffer-name))))
       (global-set-key "C-c s" 'shout-name)`,
    );
    editor.keys.pressFromKeyboard("C-c");
    expect(editor.keys.continuations).toEqual([{ key: "s", label: "Shout", isPrefix: false }]);
    editor.keys.pressFromKeyboard("s");
    await settle();
    expect(editor.echo).toBe("A!");
  });
});
