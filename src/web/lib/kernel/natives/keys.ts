import { LispError } from "../../lisp/contract";
import { isLispFunction, LispSymbol, type LispValue } from "../../lisp/values";
import type { Interpreter } from "../../lisp/contract";
import type { KernelEditor } from "../editor.svelte";
import { currentNameOf } from "../former-names";
import { Keymap } from "../keymap";
import { formatKeySequence, parseKeySequence } from "../keys";
import {
  expression,
  keymapArgument,
  nameArgument,
  stringArgument,
  textItems,
  wrongType,
  type KernelNative,
} from "./arguments";

export function keyNatives(editor: KernelEditor): KernelNative[] {
  return [
    {
      name: "kbd",
      doc: 'Return KEYS, written as Emacs writes them ("C-x C-f"), in the form the kernel uses.',
      parameters: [expression("keys")],
      category: "Keys",
      run: (keys) => normalizedKeys(keys),
    },
    {
      name: "key-description",
      doc: "Return the text a person reads for KEYS, a string or a list of keys.",
      parameters: [expression("keys")],
      category: "Keys",
      run: (keys) => normalizedKeys(keys),
    },
    {
      name: "make-keymap",
      doc: "Make the keymap NAME, held by the variable NAME, looking up in PARENT what it lacks.",
      parameters: [expression("name"), expression("parent", true)],
      category: "Keys",
      run: (name, parent = null) =>
        editor.defineKeymapWithParent(
          nameArgument(name),
          parent === null ? undefined : keymapArgument(parent),
        ),
    },
    {
      name: "define-key",
      doc: "Bind KEY in KEYMAP to COMMAND, a symbol, or to a keymap for a prefix; nil unbinds.",
      parameters: [expression("keymap"), expression("key"), expression("command")],
      category: "Keys",
      run: (keymap, key, command) => {
        bindKey(editor.lisp, keymapArgument(keymap), stringArgument(key), command);
        return command;
      },
    },
    {
      name: "global-set-key",
      doc: "Bind KEY in the global map to COMMAND.",
      parameters: [expression("key"), expression("command")],
      category: "Keys",
      run: (key, command) => {
        bindKey(editor.lisp, editor.globalMap, stringArgument(key), command);
        return command;
      },
    },
    {
      name: "global-unset-key",
      doc: "Remove the binding of KEY from the global map.",
      parameters: [expression("key")],
      category: "Keys",
      run: (key) => editor.globalMap.unbind(stringArgument(key)),
    },
    {
      name: "commandp",
      doc: "Return t when OBJECT is a command, a function a person can run by name.",
      parameters: [expression("object")],
      category: "Keys",
      run: (object) => {
        if (object instanceof LispSymbol) return editor.isCommand(object.name);
        return isLispFunction(object) && editor.isCommand(object.name);
      },
    },
    {
      name: "call-interactively",
      doc: "Read the arguments of COMMAND as a key press does and call it.",
      parameters: [expression("command")],
      category: "Keys",
      run: async (command) => {
        const name = nameArgument(command);
        if (!editor.isCommand(name)) throw wrongType("commandp", command);
        return editor.lisp.call(name, await editor.readArguments(name));
      },
    },
    {
      name: "quit",
      doc: "Stop what is going on: the keys typed so far, the minibuffer and a running command.",
      parameters: [],
      interactive: true,
      category: "Keys",
      run: () => {
        editor.keys.cancel();
        if (editor.minibuffer.active) editor.minibuffer.quit();
        if (editor.commandsRunning > 1) editor.lisp.requestQuit();
        editor.sayPrompt("Quit");
      },
    },
    {
      name: "run-command",
      doc: "Read the name of a command and run it.",
      parameters: [{ name: "command", kind: "command", prompt: "Run command: " }],
      interactive: true,
      button: "Command",
      category: "Keys",
      run: async (command) => {
        await editor.runCommand(nameArgument(command), undefined, "Run command");
      },
    },
  ];
}

function bindKey(lisp: Interpreter, keymap: Keymap, key: string, command: LispValue): void {
  if (command === null) keymap.unbind(key);
  else if (command instanceof Keymap) keymap.bindKeymap(key, command);
  else if (command instanceof LispSymbol) keymap.bind(key, currentNameOf(lisp, command.name));
  else throw wrongType("commandp", command);
}

function normalizedKeys(keys: LispValue): string {
  const text = typeof keys === "string" ? keys : textItems(keys).join(" ");
  try {
    return formatKeySequence(parseKeySequence(text));
  } catch (error) {
    throw new LispError("error", error instanceof Error ? error.message : String(error));
  }
}
