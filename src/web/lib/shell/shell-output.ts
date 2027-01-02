import type { Buffer, Editor } from "../kernel";
import { pathOnOneOf } from "../machine/machine-path";
import type { MachinesOverSocket } from "../machine/socket-machine";
import { TextBuffer } from "../text";
import { textContentOf } from "../text/text-buffers";
import { receiveKey } from "../text/text-kind";
import { bufferOfLine, keepTheLineOf, type ShownOutput } from "./ran-line";
import outputSource from "./shell-output.lisp?raw";

export const outputKind = "output";

type Machines = Pick<MachinesOverSocket, "targets">;

export async function installShellOutput(editor: Editor): Promise<void> {
  editor.registerBufferKind({
    kind: outputKind,
    receiveKey: (buffer, stroke) => receiveKey(editor, buffer, stroke),
    saved: () => undefined,
  });
  await editor.load(outputSource, "shell-output.lisp");
}

export function showOutput(
  editor: Editor,
  machines: Machines,
  shown: ShownOutput,
  shownBefore: Buffer | undefined,
): void {
  const buffer = bufferFilledWith(editor, machines, shown);
  if (!buffer) return;
  keepTheLineOf(buffer, shown);
  if (shown.text === "" || editor.current === buffer) return;
  if (editor.current === shownBefore) editor.show(buffer);
  else editor.message(`The output of ${shown.line} is ready under Show buffers.`);
}

function bufferFilledWith(
  editor: Editor,
  machines: Machines,
  shown: ShownOutput,
): Buffer | undefined {
  const { line, targetId, path, text } = shown;
  const directory = pathOnOneOf(machines.targets(), targetId, path) ?? "/";
  const open = bufferOfLine(editor.buffers, line);
  if (open) {
    fillAgain(open, text, directory);
    return open;
  }
  if (text === "") return undefined;
  return editor.createBuffer({
    kind: outputKind,
    view: "text",
    name: `*run* ${line}`,
    mode: "shell-output-mode",
    content: new TextBuffer({ text, savedText: text }),
    directory,
    readOnly: true,
  });
}

function fillAgain(buffer: Buffer, text: string, directory: string): void {
  const content = textContentOf(buffer)!;
  content.replaceAll(text);
  content.forgetUndo();
  content.markSaved(text, undefined);
  buffer.directory = directory;
}
