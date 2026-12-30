import type { FileContent } from "../../../shared/protocol";
import type { Buffer, LoadFailure } from "../kernel/contract";
import {
  openInBuffer,
  readFile,
  resolvePath,
  saveBuffer,
  showFile,
  type FileContext,
} from "../text/file-commands";
import { gotoLine } from "../text/motion-commands";
import { userError } from "../text/target";
import { textContentOf } from "../text/text-buffers";
import example from "./init-example.lisp?raw";

const initFile = "~/.config/web-shell/init.lisp";
const initFileMode = "init-file-mode";

export function installInitFile(context: FileContext): void {
  const { editor } = context;
  let failure: LoadFailure | undefined;

  const mode = editor.modeNamed(initFileMode)!;
  mode.touchRow = [{ command: "load-init-file" }, ...mode.touchRow];
  defineCommand("edit-init-file", "Init file", "Open the file with your own commands.", edit);
  defineCommand("load-init-file", "Load", "Save the init file and run it.", load);

  function defineCommand(name: string, label: string, doc: string, run: () => Promise<void>) {
    const described = { name, label, doc, category: "Files", parameters: [] };
    editor.lisp.defineFunction({ ...described, interactive: true, run });
  }

  async function edit() {
    const path = await resolvePath(context, initFile);
    const buffer = editor.bufferVisiting(path) ?? (await openInitFile(path));
    if (!buffer) return;
    buffer.mode = initFileMode;
    await showFile(editor, buffer);
    if (!failure) return;
    editor.message(failure.text);
    pointAt(failure, buffer);
  }

  async function openInitFile(path: string): Promise<Buffer | undefined> {
    const file = await readFile(context, path);
    if (file === "directory") throw userError(`${path} is a folder`);
    const openedMeanwhile = editor.bufferVisiting(path);
    if (openedMeanwhile) return openedMeanwhile;
    if (!file) {
      failure = undefined;
      editor.message("An example, not saved yet. Load saves and runs it.");
    }
    const { text, modifiedMs } = file ?? { text: example, modifiedMs: undefined };
    return openInBuffer(editor, { path, mode: initFileMode, text, modifiedMs });
  }

  async function load() {
    refuseWhileLoading();
    const path = await resolvePath(context, initFile);
    const buffer = editor.bufferVisiting(path);
    if (buffer && !(await isSaved(buffer))) return;
    const file = await readFile(context, path);
    if (file === undefined || file === "directory")
      throw userError("There is no init file yet. Menu, Init file opens an example.");
    refuseWhileLoading();
    if (buffer) showWhatIsOnDisk(buffer, file);
    failure = await editor.load(file.text, "init.lisp");
    if (!failure) editor.message("Init file loaded");
    else if (buffer) pointAt(failure, buffer);
  }

  async function isSaved(buffer: Buffer): Promise<boolean> {
    const text = textContentOf(buffer)!;
    const hasSomethingToSave = () => text.modified || text.modifiedMs === undefined;
    if (hasSomethingToSave()) await saveBuffer(context, { editor, buffer, text });
    return !hasSomethingToSave();
  }

  function showWhatIsOnDisk(buffer: Buffer, { text: onDisk, modifiedMs }: FileContent) {
    const text = textContentOf(buffer)!;
    if (text.modified || text.fileText() === onDisk) return;
    text.replaceAll(onDisk);
    text.markSaved(onDisk, modifiedMs);
  }

  function pointAt({ line }: LoadFailure, buffer: Buffer) {
    if (line !== undefined) gotoLine(textContentOf(buffer)!, line);
  }

  function refuseWhileLoading() {
    if (editor.loading) throw userError("The init file is still loading. Quit stops it.");
  }
}
