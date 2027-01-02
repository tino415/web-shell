import { diagramFeature, openDiagram, textModeBehind } from "../diagram";
import { fileNameReader } from "../files/file-name-reader";
import type { Buffer, BufferKind, BufferView, Editor } from "../kernel";
import { LispError } from "../lisp/contract";
import { MachineError, type MachineClient } from "../machine/client";
import {
  onceItsMachinesAreNamed,
  socketMachine,
  type AnnouncedMachines,
  type MachinesOverSocket,
} from "../machine/socket-machine";
import { textFeature } from "../text";
import {
  openFilesAt,
  openInBuffer,
  readFile,
  resolvePath,
  showFile,
  whileChangingOnDisk,
  type FileContext,
  type OpenFile,
  type WhereNow,
} from "../text/file-commands";
import { textContentOf } from "../text/text-buffers";
import { textBufferKind, type SavedText } from "../text/text-kind";
import { installInitFile, type StartOfTheFile } from "./init-file";
import type { ShownOutput } from "./ran-line";
import { serverIsUnreachable } from "./shell-feature";
import { installShellOutput, showOutput } from "./shell-output";

export interface FileEditor {
  views: Record<string, BufferView>;
  open(path: string, isStillWanted: () => boolean): Promise<boolean>;
  openFilesAt(path: string): Promise<OpenFile[]>;
  whileChangingOnDisk(paths: readonly string[], change: () => Promise<WhereNow>): Promise<void>;
  loadInitFile(): Promise<StartOfTheFile>;
  showOutput(shown: ShownOutput, shownBefore: Buffer | undefined): void;
}

interface Surroundings {
  machines: AnnouncedMachines;
  filesAreBack: Promise<void>;
}

export async function installFileEditor(
  editor: Editor,
  { machines, filesAreBack }: Surroundings,
): Promise<FileEditor> {
  const machine = socketMachine(machines);
  const feature = textFeature({ machine });
  const diagram = diagramFeature({
    firstSteps: ["shell-run", "shell-send", "shell-insert", "shell-lines"],
  });
  await feature.install(editor);
  await diagram.install(editor);
  await installShellOutput(editor);
  const { loadAtStart } = installInitFile({ editor, machine });
  editor.registerQuestion(
    "file",
    fileNameReader(onceItsMachinesAreNamed(machine, machines), () => knownHomeOf(machines)),
  );
  const waitForTheFiles = waitingFor(filesAreBack, machines.connection);
  for (const name of ["open-file", "open-scratch", "open-init-file", "load-init-file"])
    runOnceBack(editor, name, waitForTheFiles);
  editor.registerBufferKind(keepingUnsavedText(editor, machine));
  return {
    views: { ...feature.views, ...diagram.views },
    open: async (path, isStillWanted) => {
      await filesAreBack;
      return isStillWanted() && openExisting({ editor, machine }, path, isStillWanted);
    },
    openFilesAt: async (path) => {
      await filesAreBack;
      return openFilesAt(editor, path);
    },
    whileChangingOnDisk: async (paths, change) => {
      await filesAreBack;
      await whileChangingOnDisk(editor, paths, change);
    },
    loadInitFile: async () => {
      try {
        return await loadAtStart();
      } catch (error) {
        editor.report(error);
        return "over";
      }
    },
    showOutput: (shown, shownBefore) => showOutput(editor, machines, shown, shownBefore),
  };
}

function knownHomeOf({ targets }: MachinesOverSocket): string | undefined {
  return targets().find(({ kind }) => kind === "local")?.facts?.home;
}

function waitingFor(
  filesAreBack: Promise<void>,
  connection: MachinesOverSocket["connection"],
): () => Promise<void> {
  let areBack = false;
  void filesAreBack.then(() => (areBack = true));
  return async () => {
    if (!areBack && connection.currentStatus.kind === "waiting")
      throw new LispError("user-error", serverIsUnreachable);
    await filesAreBack;
  };
}

function runOnceBack(editor: Editor, name: string, waitForTheFiles: () => Promise<void>): void {
  const { lisp } = editor;
  const [opens, described] = [lisp.functionNamed(name)!, lisp.describeFunction(name)!];
  lisp.defineFunction({
    ...described,
    interactive: true,
    run: async (...args) => {
      const shownBefore = editor.current;
      await waitForTheFiles();
      const { current } = editor;
      const userMovedOn = current !== shownBefore && current?.kind !== "text";
      return userMovedOn ? null : lisp.call(opens, args);
    },
  });
}

async function openExisting(
  context: FileContext,
  path: string,
  isStillWanted: () => boolean,
): Promise<boolean> {
  const { editor } = context;
  try {
    const absolute = await resolvePath(context, path);
    const buffer =
      editor.bufferVisiting(absolute) ?? (await bufferOfExisting(context, absolute, isStillWanted));
    if (!buffer || !isStillWanted()) return false;
    await showFile(editor, buffer);
    return true;
  } catch (error) {
    if (!isRefusal(error)) editor.report(error);
    return false;
  }
}

async function bufferOfExisting(
  context: FileContext,
  path: string,
  isStillWanted: () => boolean,
): Promise<Buffer | undefined> {
  const { editor } = context;
  const file = await readFile(context, path);
  if (file === undefined || file === "directory" || !isStillWanted()) return undefined;
  const { text, modifiedMs } = file;
  return editor.bufferVisiting(path) ?? openInBuffer(editor, { path, text, modifiedMs });
}

function isRefusal(error: unknown): boolean {
  if (error instanceof MachineError) return true;
  return error instanceof LispError && error.condition === "user-error";
}

function keepingUnsavedText(editor: Editor, machine: MachineClient): BufferKind {
  const kind = textBufferKind(editor, machine);
  const untilConnected = textBufferKind(editor, unreachableUntilConnected(machine));
  return {
    ...kind,
    restore: async (entry) => {
      const saved = entry as Partial<SavedText>;
      const textMode = textModeBehind(saved.mode);
      if (textMode === undefined) return restoreText(saved);
      const restored = await restoreText({ ...saved, mode: textMode });
      if (restored) openDiagram(editor, restored);
      return restored;
    },
  };

  async function restoreText(saved: Partial<SavedText>): Promise<Buffer | undefined> {
    const { path, text, modifiedMs } = saved;
    if (text === undefined) return untilConnected.restore!(saved);
    const restored = await kind.restore!(saved);
    if (restored && path !== undefined) putUnsavedText(restored, text, modifiedMs);
    return restored;
  }
}

function putUnsavedText(buffer: Buffer, saved: string, modifiedMs: number | undefined): void {
  const text = textContentOf(buffer)!;
  if (text.fileText() === saved) return;
  if (text.modified) throw new Error("it is open with other unsaved text");
  text.replaceAll(saved);
  text.modifiedMs = modifiedMs;
}

function unreachableUntilConnected(machine: MachineClient): MachineClient {
  return {
    call: (route, request) =>
      machine.call(route, request).catch((error: unknown) => {
        const isEarly = error instanceof MachineError && error.code === "not-connected";
        throw isEarly ? new MachineError("unreachable", error.message) : error;
      }),
  };
}
