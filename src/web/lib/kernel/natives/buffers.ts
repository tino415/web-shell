import { LispError } from "../../lisp/contract";
import { intern, isTruthy, type LispValue } from "../../lisp/values";
import type { KernelEditor } from "../editor.svelte";
import { yOrNo } from "../parameter-readers";
import {
  bufferArgument,
  existingBuffer,
  expression,
  nameArgument,
  stringArgument,
  type KernelNative,
} from "./arguments";

export function bufferNatives(editor: KernelEditor): KernelNative[] {
  const field = <T>(
    value: LispValue,
    read: (buffer: NonNullable<KernelEditor["current"]>) => T,
  ) => {
    const buffer = bufferArgument(editor, value);
    return buffer ? read(buffer) : undefined;
  };
  const optionalBuffer = expression("buffer", true);
  return [
    {
      name: "current-buffer",
      doc: "Return the buffer on screen, or nil when none is open.",
      parameters: [],
      category: "Buffers",
      run: () => editor.current,
    },
    {
      name: "buffer-list",
      doc: "Return the list of buffers, the most recently shown first.",
      parameters: [],
      category: "Buffers",
      run: () => [...editor.buffers],
    },
    {
      name: "get-buffer",
      doc: "Return the buffer named NAME, or nil.",
      parameters: [expression("name")],
      category: "Buffers",
      run: (name) => editor.bufferNamed(stringArgument(name)),
    },
    {
      name: "buffer-name",
      doc: "Return the name of BUFFER, by default the current one.",
      parameters: [optionalBuffer],
      category: "Buffers",
      run: (buffer = null) => field(buffer, (found) => found.name),
    },
    {
      name: "buffer-file-name",
      doc: "Return the path of the file BUFFER visits, or nil.",
      parameters: [optionalBuffer],
      category: "Buffers",
      run: (buffer = null) => field(buffer, (found) => found.path),
    },
    {
      name: "buffer-kind",
      doc: "Return the kind of BUFFER as a symbol: text, files, terminal or list.",
      parameters: [optionalBuffer],
      category: "Buffers",
      run: (buffer = null) => field(buffer, (found) => intern(found.kind)),
    },
    {
      name: "buffer-mode",
      doc: "Return the mode of BUFFER as a symbol.",
      parameters: [optionalBuffer],
      category: "Buffers",
      run: (buffer = null) => field(buffer, (found) => intern(found.mode)),
    },
    {
      name: "set-mode",
      doc: "Put BUFFER, by default the current one, in MODE and run the hook MODE-hook.",
      parameters: [expression("mode"), optionalBuffer],
      category: "Buffers",
      run: async (mode, buffer = null) => {
        const name = nameArgument(mode);
        if (!editor.modeNamed(name)) throw new LispError("user-error", `Unknown mode: ${name}`);
        existingBuffer(editor, buffer).mode = name;
        await editor.runHook(`${name}-hook`);
        return intern(name);
      },
    },
    {
      name: "buffer-modified-p",
      doc: "Return t when BUFFER has changes not saved.",
      parameters: [optionalBuffer],
      category: "Buffers",
      run: (buffer = null) => field(buffer, (found) => found.modified),
    },
    {
      name: "set-buffer-modified-p",
      doc: "Mark BUFFER as modified when FLAG is non-nil, else as saved.",
      parameters: [expression("flag"), optionalBuffer],
      category: "Buffers",
      run: (flag, buffer = null) => {
        existingBuffer(editor, buffer).modified = isTruthy(flag);
        return flag;
      },
    },
    {
      name: "rename-buffer",
      doc: "Give BUFFER, by default the current one, the name NAME.",
      parameters: [expression("name"), optionalBuffer],
      category: "Buffers",
      run: (name, buffer = null) => {
        const newName = stringArgument(name);
        const target = existingBuffer(editor, buffer);
        const holder = editor.bufferNamed(newName);
        if (holder && holder !== target) {
          throw new LispError("user-error", `Buffer name ${newName} is in use`);
        }
        target.name = newName;
        return newName;
      },
    },
    {
      name: "buffer-local-value",
      doc: "Return the value NAME has in BUFFER, or nil.",
      parameters: [expression("name"), optionalBuffer],
      category: "Buffers",
      run: (name, buffer = null) =>
        field(buffer, (found) => found.locals.get(nameArgument(name)) ?? null),
    },
    {
      name: "set-buffer-local",
      doc: "Give NAME the VALUE in BUFFER alone, by default the current one.",
      parameters: [expression("name"), expression("value"), optionalBuffer],
      category: "Buffers",
      run: (name, value, buffer = null) => {
        existingBuffer(editor, buffer).locals.set(nameArgument(name), value);
        return value;
      },
    },
    {
      name: "switch-to-buffer",
      doc: "Show BUFFER.",
      parameters: [{ name: "buffer", kind: "buffer", prompt: "Switch to buffer: " }],
      interactive: true,
      label: "Buffer",
      category: "Buffers",
      run: (buffer) => {
        const target = existingBuffer(editor, buffer);
        editor.show(target);
        return target;
      },
    },
    {
      name: "kill-buffer",
      doc: "Close BUFFER, by default the current one, asking first when it has changes not saved.",
      parameters: [optionalBuffer],
      interactive: true,
      label: "Kill",
      category: "Buffers",
      run: async (buffer = null) => {
        const target = existingBuffer(editor, buffer);
        const question = `Buffer ${target.name} modified; kill anyway? `;
        if (target.modified && !(await yOrNo(editor, question))) return false;
        editor.kill(target);
        return true;
      },
    },
    {
      name: "next-buffer",
      doc: "Show the next buffer of the list; the one on screen goes to its end.",
      parameters: [],
      interactive: true,
      label: "Next",
      category: "Buffers",
      run: () => editor.showNextBuffer(),
    },
    {
      name: "previous-buffer",
      doc: "Show the last buffer of the list.",
      parameters: [],
      interactive: true,
      label: "Previous",
      category: "Buffers",
      run: () => editor.showPreviousBuffer(),
    },
    {
      name: "kill-new",
      doc: "Put TEXT at the front of the kill ring and on the clipboard.",
      parameters: [expression("text")],
      category: "Buffers",
      run: (text) => {
        editor.killRing.push(stringArgument(text));
        return text;
      },
    },
    {
      name: "current-kill",
      doc: "Return the newest text of the kill ring; with N, step N entries back first.",
      parameters: [expression("n", true)],
      category: "Buffers",
      run: (steps = null) => {
        const count = typeof steps === "number" ? steps : 0;
        for (let step = 0; step < count; step++) editor.killRing.rotate();
        return editor.killRing.current();
      },
    },
  ];
}
