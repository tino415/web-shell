import type { BrowsedEntry } from "../../../shared/files";
import type { Candidate, CompletionSource, QuestionOfKind } from "../kernel/contract";
import { promptOf } from "../kernel/parameter-readers";
import { MachineError, type MachineClient, type MachineErrorCode } from "../machine/client";
import { splitMachine } from "../machine/machine-path";
import { joinPath } from "../machine/paths";
import { byFoldersFirst } from "./entry-format";
import { folderForMinibuffer, splitAtLastSegment } from "./file-paths";
import { resolvePathFrom, startsAtHome } from "./resolve-path";

export function fileNameReader(
  machine: MachineClient,
  knownHome: () => string | undefined,
): QuestionOfKind {
  return (parameter, editor) => {
    const base = editor.current?.directory ?? "~";
    return {
      request: {
        prompt: promptOf(parameter),
        initial: folderForMinibuffer(base, knownHome()),
        completion: fileNameCompletion(machine, base),
      },
      valueOf: (text) => {
        if (text === "" && parameter.optional) return text;
        return text.startsWith("/") || startsAtHome(text) ? text : joinPath(base, text);
      },
    };
  };
}

export function fileNameCompletion(machine: MachineClient, base: string): CompletionSource {
  const entriesOf = askingOnceWhileInOneFolder((folder) => entriesIn(machine, folder));
  return async (input) => {
    const { folderPart, segment } = splitAtLastSegment(input);
    const entries = await resolvePathFrom(machine, base, folderPart).then(entriesOf, () => []);
    return entries
      .filter(({ name }) => name.startsWith(segment))
      .filter(({ name }) => segment.startsWith(".") || !name.startsWith("."))
      .map((entry) => candidateOf(folderPart, entry))
      .filter(({ value }) => folderPart !== "" || !startsAtHome(value));
  };
}

type EntriesOfFolder = (folder: string) => Promise<BrowsedEntry[]>;

interface AskedFolder {
  folder: string;
  entries: Promise<BrowsedEntry[]>;
}

function askingOnceWhileInOneFolder(ask: EntriesOfFolder): EntriesOfFolder {
  let last: AskedFolder | undefined;
  return (folder) => {
    if (last?.folder === folder) return last.entries;
    const asked: AskedFolder = {
      folder,
      entries: ask(folder).catch((error: unknown) => {
        if (!isLasting(error) && last === asked) last = undefined;
        return [];
      }),
    };
    last = asked;
    return asked.entries;
  };
}

const lastingRefusals: MachineErrorCode[] = ["not-found", "permission-denied", "invalid-path"];

function isLasting(error: unknown): boolean {
  return error instanceof MachineError && lastingRefusals.includes(error.code);
}

async function entriesIn(machine: MachineClient, folder: string): Promise<BrowsedEntry[]> {
  const { entries } = await machine.call("/api/files/list", { path: folder });
  return entries
    .filter(({ name }) => fitsTheInput(name) && staysOnTheMachine(folder, name))
    .sort(byFoldersFirst);
}

function fitsTheInput(name: string): boolean {
  return !/[\uFFFD\r\n]/.test(name);
}

function staysOnTheMachine(folder: string, name: string): boolean {
  return splitMachine(joinPath(folder, name)).machine === splitMachine(folder).machine;
}

function candidateOf(folderPart: string, { name, kind }: BrowsedEntry): Candidate {
  if (kind !== "directory") return { value: folderPart + name, label: name };
  const label = `${name}/`;
  return { value: folderPart + label, label, continues: true };
}
