import type {
  DirectoryMaking,
  FileFailure,
  FileKind,
  FileStat,
  TextReading,
  TextWriting,
} from "../../shared/text-files";
import { AgentProtocolError, takeFields } from "../agent/wire";

export function parseFileStat(payload: Buffer): FileStat {
  const { fields, rest } = takeFields(payload, 1);
  const failure = failures.get(fields[0]!);
  if (failure !== undefined) return { done: false, failure };
  expectAnswer(fields[0]!, "found");
  const [kind, size, time] = takeFields(rest, 3).fields;
  return { done: true, kind: fileKind(kind!), size: wholeNumber(size!), modifiedMs: msOf(time!) };
}

export function parseTextReading(payload: Buffer, limit: number): TextReading {
  const { fields, rest } = takeFields(payload, 1);
  const failure = failures.get(fields[0]!);
  if (failure !== undefined) return { done: false, failure };
  expectAnswer(fields[0]!, "read");
  const { fields: times, rest: bytes } = takeFields(rest, 1);
  if (bytes.length > limit) return { done: false, failure: "tooLarge" };
  const text = strictText(bytes);
  if (text === undefined) return { done: false, failure: "notText" };
  return { done: true, text, modifiedMs: msOf(times[0]!) };
}

export function parseTextWriting(payload: Buffer): TextWriting {
  const { fields, rest } = takeFields(payload, 1);
  const failure = failures.get(fields[0]!);
  if (failure !== undefined) return { done: false, failure };
  expectAnswer(fields[0]!, "written");
  return { done: true, modifiedMs: msOf(takeFields(rest, 1).fields[0]!) };
}

export function parseDirectoryMaking(payload: Buffer): DirectoryMaking {
  const answer = takeFields(payload, 1).fields[0]!;
  const failure = failures.get(answer);
  if (failure !== undefined) return { done: false, failure };
  expectAnswer(answer, "made");
  return { done: true };
}

export function agentTimeOf(modifiedMs: number): string {
  return String(Math.round(modifiedMs * 1000));
}

function msOf(microseconds: string): number {
  return wholeNumber(microseconds) / 1000;
}

const failures: ReadonlyMap<string, FileFailure> = new Map([
  ["missing", "missing"],
  ["changed", "changed"],
  ["exists", "exists"],
  ["denied", "denied"],
  ["is-a-directory", "isADirectory"],
  ["not-a-file", "notAFile"],
]);

const kinds: readonly FileKind[] = ["file", "directory", "other"];

function fileKind(name: string): FileKind {
  const kind = kinds.find((known) => known === name);
  if (kind === undefined) throw unexpected(name);
  return kind;
}

function wholeNumber(digits: string): number {
  if (!/^-?\d{1,16}$/.test(digits)) throw unexpected(digits);
  return Number(digits);
}

function expectAnswer(answer: string, expected: string): void {
  if (answer !== expected) throw unexpected(answer);
}

function unexpected(answer: string): AgentProtocolError {
  return new AgentProtocolError(`unexpected answer about a file: ${JSON.stringify(answer)}`);
}

function strictText(bytes: Buffer): string | undefined {
  if (bytes.includes(0)) return undefined;
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return undefined;
  }
}
