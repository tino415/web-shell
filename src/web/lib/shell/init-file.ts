import { tick } from "svelte";
import type { FileContent } from "../../../shared/protocol";
import { isDiagram, selectWhatHoldsTheCursor } from "../diagram";
import type { Buffer, LoadFailure } from "../kernel/contract";
import { failureOf } from "../kernel/failures";
import { MachineError } from "../machine/client";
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
const initDiagramMode = "init-diagram-mode";
const loadingKey = "web-shell.init-file-loading";

export type StartOfTheFile = "over" | "unreachable";

interface FailedLoad {
  failure: LoadFailure;
  source: string;
}

export function installInitFile(
  context: FileContext,
  storage: Storage = localStorage,
): { loadAtStart(): Promise<StartOfTheFile> } {
  const { editor } = context;
  let lastFailed: FailedLoad | undefined;
  let hasRun = false;

  for (const name of [initFileMode, initDiagramMode]) putLoadFirstInTheRowOf(name);
  defineCommand("edit-init-file", "Init file", "Open the file with your own commands.", edit);
  defineCommand("load-init-file", "Load", "Save the init file and run it.", load);
  return { loadAtStart };

  function putLoadFirstInTheRowOf(name: string) {
    const mode = editor.modeNamed(name)!;
    mode.touchRow = [{ command: "load-init-file" }, ...mode.touchRow];
  }

  function defineCommand(name: string, label: string, doc: string, run: () => Promise<void>) {
    const described = { name, label, doc, category: "Files", parameters: [] };
    editor.lisp.defineFunction({ ...described, interactive: true, run });
  }

  async function loadAtStart(): Promise<StartOfTheFile> {
    let source: string | undefined;
    try {
      source = await sourceAtStart();
    } catch (error) {
      editor.message(`Init file not read: ${reasonOf(error)}`);
      return isUnreachable(error) ? "unreachable" : "over";
    }
    if (source !== undefined && !hasRun) await runUnlessItNeverFinished(source);
    return "over";
  }

  async function sourceAtStart(): Promise<string | undefined> {
    const file = await readInitFile(await resolvePath(context, initFile));
    if (!file) unmark();
    return file?.text;
  }

  async function runUnlessItNeverFinished(source: string) {
    if (storage.getItem(loadingKey) === null) return evaluate(source);
    const text = "Init file skipped: it did not finish last time. Load tries it again.";
    lastFailed = { failure: { text }, source };
    editor.message(text);
  }

  async function readInitFile(path: string): Promise<FileContent | undefined> {
    const file = await readFile(context, path);
    if (file === "directory") throw userError(`${path} is a folder`);
    return file;
  }

  async function evaluate(source: string) {
    hasRun = true;
    markIfThereIsRoom();
    const failure = await editor.load(source, "init.lisp");
    lastFailed = failure && { failure, source };
    await tick();
    unmark();
  }

  function markIfThereIsRoom() {
    try {
      storage.setItem(loadingKey, "true");
    } catch {
      unmark();
    }
  }

  function unmark() {
    storage.removeItem(loadingKey);
  }

  async function edit() {
    const path = await resolvePath(context, initFile);
    const buffer = editor.bufferVisiting(path) ?? (await openInitFile(path));
    if (!buffer) return;
    buffer.mode = isDiagram(buffer) ? initDiagramMode : initFileMode;
    await showFile(editor, buffer);
    if (!lastFailed || textContentOf(buffer)!.fileText() !== lastFailed.source) return;
    editor.message(lastFailed.failure.text);
    pointAt(lastFailed.failure, buffer);
  }

  async function openInitFile(path: string): Promise<Buffer | undefined> {
    const file = await readInitFile(path);
    const openedMeanwhile = editor.bufferVisiting(path);
    if (openedMeanwhile) return openedMeanwhile;
    if (!file) editor.message("An example, not saved yet. Load saves and runs it.");
    const { text, modifiedMs } = file ?? { text: example, modifiedMs: undefined };
    return openInBuffer(editor, { path, mode: initFileMode, text, modifiedMs });
  }

  async function load() {
    refuseWhileLoading();
    const path = await resolvePath(context, initFile);
    refuseOnACopy(path);
    const buffer = editor.bufferVisiting(path);
    const file = buffer ? await savedInitFile(buffer) : await readInitFile(path);
    if (file === "not saved") return;
    if (!file) throw userError("There is no init file yet. Menu, Init file opens an example.");
    refuseWhileLoading();
    if (buffer) showWhatIsOnDisk(buffer, file);
    await evaluate(file.text);
    if (!lastFailed) editor.message("Init file loaded");
    else if (buffer) pointAt(lastFailed.failure, buffer);
  }

  function refuseOnACopy(path: string) {
    const { current } = editor;
    const isTheInitFile = current?.mode === initFileMode || current?.mode === initDiagramMode;
    if (isTheInitFile && current.path !== path)
      throw userError(`Load runs ${path}, not this copy of it.`);
  }

  async function savedInitFile(buffer: Buffer): Promise<FileContent | "not saved" | undefined> {
    const text = textContentOf(buffer)!;
    const hasSomethingToSave = text.modified || text.modifiedMs === undefined;
    if (hasSomethingToSave && !(await isWritten(buffer))) return "not saved";
    const file = await readInitFile(buffer.path!);
    if (file || hasSomethingToSave) return file;
    text.markSaved("", undefined);
    return savedInitFile(buffer);
  }

  async function isWritten(buffer: Buffer): Promise<boolean> {
    const text = textContentOf(buffer)!;
    const before = text.modifiedMs;
    await saveBuffer(context, { editor, buffer, text });
    return text.modifiedMs !== undefined && (!text.modified || text.modifiedMs !== before);
  }

  function showWhatIsOnDisk(buffer: Buffer, { text: onDisk, modifiedMs }: FileContent) {
    const text = textContentOf(buffer)!;
    if (text.modified) return;
    if (text.fileText() !== onDisk) text.replaceAll(onDisk);
    text.markSaved(onDisk, modifiedMs);
  }

  function pointAt({ line }: LoadFailure, buffer: Buffer) {
    if (line === undefined) return;
    gotoLine(textContentOf(buffer)!, line);
    if (isDiagram(buffer)) selectWhatHoldsTheCursor(editor, buffer);
  }

  function refuseWhileLoading() {
    if (editor.loading) throw userError("The init file is still loading. Quit stops it.");
  }
}

function isUnreachable(error: unknown): boolean {
  return error instanceof MachineError && error.code === "unreachable";
}

function reasonOf(error: unknown): string {
  const failure = failureOf(error);
  return failure.kind === "quit" ? "Quit" : failure.text.replace(/^Not read: /, "");
}
