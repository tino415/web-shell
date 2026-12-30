import type {
  BrowsedEntry,
  DirectoryReading,
  EntryKind,
  FolderMeasuring,
  UnopenedReason,
} from "../../shared/files";
import { AgentProtocolError, splitFields } from "../agent/wire";

export function parseDirectoryReading(payload: Buffer): DirectoryReading {
  const [answer = "", ...fields] = splitFields(payload);
  const reason = unopenedReasons.get(answer);
  if (reason !== undefined) return { opened: false, reason };
  if (answer !== "listed") {
    throw new AgentProtocolError(`unexpected directory reading: ${JSON.stringify(answer)}`);
  }
  return parseListedEntries(fields);
}

export function parseFolderMeasuring(payload: Buffer): FolderMeasuring {
  const [answer = "", ...fields] = splitFields(payload);
  const reason = unopenedReasons.get(answer);
  if (reason !== undefined) return { measured: false, reason };
  if (answer !== "measured" || fields.length !== 4) {
    throw new AgentProtocolError(`unexpected folder measuring: ${JSON.stringify(answer)}`);
  }
  const [files, folders, bytes, whole] = fields.map(Number) as [number, number, number, number];
  return { measured: true, files, folders, bytes, whole: whole === 1 };
}

const unopenedReasons: ReadonlyMap<string, UnopenedReason> = new Map([
  ["missing", "missing"],
  ["not-a-directory", "notADirectory"],
  ["denied", "denied"],
]);

function parseListedEntries([countOfAll = "", ...fields]: string[]): DirectoryReading {
  const end = endOfNames(fields);
  const stats = fields.slice(end + 1);
  const entries: BrowsedEntry[] = [];
  let nextStat = 0;
  for (let index = 0; index < end; index += 2) {
    const name = fields[index + 1]!;
    const hasStat = stats[nextStat] === `./${name}`;
    entries.push({
      name,
      ...parseKind(fields[index]!),
      size: hasStat ? Number(stats[nextStat + 1]) : null,
      modifiedAt: hasStat ? parseChangeTime(stats[nextStat + 2]!) : null,
    });
    if (hasStat) nextStat += 3;
  }
  return { opened: true, entries, truncated: Number(countOfAll) > entries.length };
}

const lastDateMs = 8.64e15;

function parseChangeTime(seconds: string): number | null {
  const time = Number(seconds) * 1000;
  return Math.abs(time) <= lastDateMs ? time : null;
}

function endOfNames(fields: string[]): number {
  for (let index = 0; index < fields.length; index += 2) {
    if (fields[index] === "") return index;
  }
  throw new AgentProtocolError("the directory reading ends before its names do");
}

const kinds: Record<string, EntryKind> = { d: "directory", f: "file", o: "other" };

function parseKind(field: string): Pick<BrowsedEntry, "kind" | "isLink"> {
  return { kind: kinds[field.charAt(0)] ?? "other", isLink: field.endsWith("l") };
}
