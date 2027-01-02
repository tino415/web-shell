import { tick } from "svelte";
import type { FileContent } from "../../../shared/protocol";
import {
  describeDiagramsOf,
  isDiagram,
  letGoOfTheSelection,
  openDiagram,
  selectWhatHoldsTheCursor,
} from "../diagram";
import type { Buffer, LoadFailure } from "../kernel/contract";
import { failureOf } from "../kernel/failures";
import type { CommandRun } from "../kernel/ran-log";
import { readSource, type LispValue } from "../lisp";
import { MachineError } from "../machine/client";
import { parentOf } from "../machine/paths";
import {
  openInBuffer,
  readFile,
  resolvePath,
  savedUnlessRefused,
  showFile,
  type FileContext,
} from "../text/file-commands";
import { gotoLine } from "../text/motion-commands";
import { userError } from "../text/target";
import { textContentOf } from "../text/text-buffers";
import example from "./init-example.lisp?raw";
import { initFileStatus, InitFileState, isBlank } from "./init-file-state.svelte";

const initFile = "~/.config/web-shell/init.lisp";
const initFileMode = "init-file-mode";
const initDiagramMode = "init-diagram-mode";
const keyRow = "touch-row";
const loadingKey = "web-shell.init-file-loading";

export type StartOfTheFile = "over" | "unreachable";

export function installInitFile(
  context: FileContext,
  storage: Storage = localStorage,
): { loadAtStart(): Promise<StartOfTheFile> } {
  const { editor } = context;
  const state = new InitFileState();
  let beforeTheFirstRun: { keyRow: LispValue } | undefined;
  let hasRun = false;

  putLoadFirstInTheRowOf(initFileMode);
  describeDiagramsOf(editor, initDiagramMode, { status, example: exampleFor });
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

  function status(buffer: Buffer) {
    if (!isTheInitFile(buffer)) return undefined;
    return initFileStatus(state, textContentOf(buffer)!, editor.loading, {
      load: () => editor.runCommand("load-init-file", undefined, "button"),
      showWhereItStopped: () => showTheFailure(buffer),
    });
  }

  function exampleFor(buffer: Buffer) {
    if (!isTheInitFile(buffer) || !isBlank(textContentOf(buffer)!)) return undefined;
    return { button: "Start from the example", text: example };
  }

  function isTheInitFile({ path }: Buffer): boolean {
    return path !== undefined && path === state.path;
  }

  async function pathOfTheInitFile(): Promise<string> {
    return (state.path = await resolvePath(context, initFile));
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
    const file = await readInitFile(await pathOfTheInitFile());
    if (!file) unmark();
    return file?.text;
  }

  async function runUnlessItNeverFinished(source: string) {
    if (storage.getItem(loadingKey) === null) return evaluate(source);
    const text = "Init file skipped: it did not finish last time. Load tries it again.";
    state.skipped(source, text);
    editor.message(text);
  }

  async function readInitFile(path: string): Promise<FileContent | undefined> {
    const file = await readFile(context, path);
    if (file === "directory") throw userError(`${path} is a folder`);
    return file;
  }

  async function evaluate(source: string) {
    if (readsWhole(source)) putTheKeyRowBack();
    hasRun = true;
    state.loadBegins();
    markIfThereIsRoom();
    state.loadEnded(source, await editor.load(source, "init.lisp"));
    await tick();
    unmark();
  }

  function putTheKeyRowBack() {
    if (beforeTheFirstRun) editor.lisp.setVariable(keyRow, beforeTheFirstRun.keyRow);
    else beforeTheFirstRun = { keyRow: editor.lisp.variable(keyRow) };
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
    const path = await pathOfTheInitFile();
    const buffer = editor.bufferVisiting(path) ?? (await openInitFile(path));
    if (!buffer) return;
    buffer.mode = isDiagram(buffer) ? initDiagramMode : initFileMode;
    await showFile(editor, buffer);
    if (textContentOf(buffer)!.fileText() === state.lastFailed?.source) showTheFailure(buffer);
  }

  function showTheFailure(buffer: Buffer) {
    const { failure } = state.lastFailed!;
    editor.message(failure.text);
    pointAt(failure, buffer);
  }

  async function openInitFile(path: string): Promise<Buffer | undefined> {
    const file = await readInitFile(path);
    const openedMeanwhile = editor.bufferVisiting(path);
    if (openedMeanwhile) return openedMeanwhile;
    const { text, modifiedMs } = file ?? { text: "", modifiedMs: undefined };
    const buffer = await openInBuffer(editor, { path, mode: initFileMode, text, modifiedMs });
    if (buffer && openDiagram(editor, buffer)) letGoOfTheSelection(editor, buffer);
    return buffer;
  }

  async function load() {
    refuseWhileLoading();
    const run = editor.ranLog.latestRunOf("load-init-file");
    const path = await pathOfTheInitFile();
    refuseOnACopy(path);
    const buffer = editor.bufferVisiting(path);
    const file = buffer ? await savedInitFile(buffer, path) : await readInitFile(path);
    if (file === "not saved") return;
    if (!file) throw userError("There is no init file yet. Menu, Init file starts one.");
    refuseWhileLoading();
    if (buffer) showWhatIsOnDisk(buffer, file);
    await evaluate(file.text);
    if (state.lastFailed) tellThatItFailed(run, state.lastFailed.failure);
    else editor.message("Init file loaded");
    if (!buffer) return;
    if (state.lastFailed) pointAt(state.lastFailed.failure, buffer);
    else if (isDiagram(buffer)) letGoOfTheSelection(editor, buffer);
  }

  function tellThatItFailed(run: CommandRun | undefined, { text, wasQuit }: LoadFailure) {
    if (run) editor.ranLog.failed(run, wasQuit ? { kind: "quit" } : { kind: "error", text });
  }

  function refuseOnACopy(path: string) {
    const { current } = editor;
    const looksLikeIt = current?.mode === initFileMode || current?.mode === initDiagramMode;
    if (looksLikeIt && current.path !== path)
      throw userError(`Load runs ${path}, not this copy of it.`);
  }

  async function savedInitFile(
    buffer: Buffer,
    path: string,
  ): Promise<FileContent | "not saved" | undefined> {
    const text = textContentOf(buffer)!;
    if (text.modifiedMs === undefined && isBlank(text)) return undefined;
    const hasSomethingToSave = text.modified || text.modifiedMs === undefined;
    if (hasSomethingToSave && !(await isWritten(buffer, path))) return "not saved";
    const file = await readInitFile(path);
    if (file || hasSomethingToSave) return file;
    text.markSaved("", undefined);
    return savedInitFile(buffer, path);
  }

  async function isWritten(buffer: Buffer, path: string): Promise<boolean> {
    const text = textContentOf(buffer)!;
    const whenAsked = text.fileText();
    await context.machine.call("/api/files/make-directory", { path: parentOf(path) });
    if (text.fileText() !== whenAsked) throw userError("The buffer changed, try again");
    const isSaved = await savedUnlessRefused(context, { editor, buffer, text });
    return isSaved && buffer.path === path;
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

function readsWhole(source: string): boolean {
  try {
    readSource(source);
    return true;
  } catch {
    return false;
  }
}

function isUnreachable(error: unknown): boolean {
  return error instanceof MachineError && error.code === "unreachable";
}

function reasonOf(error: unknown): string {
  const failure = failureOf(error);
  return failure.kind === "quit" ? "Quit" : failure.text.replace(/^Not read: /, "");
}
