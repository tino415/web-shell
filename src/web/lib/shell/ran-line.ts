import type { Buffer } from "../kernel";
import { LispError } from "../lisp/contract";

export interface RanLine {
  line: string;
  targetId: string;
  path: string;
}

export type ShownOutput = RanLine & { text: string };

const ranLines = new WeakMap<Buffer, RanLine>();

export function keepTheLineOf(buffer: Buffer, { line, targetId, path }: RanLine): void {
  ranLines.set(buffer, { line, targetId, path });
}

export function lineKeptFor(buffer: Buffer | undefined): RanLine | undefined {
  return buffer && ranLines.get(buffer);
}

export function lineRanIn(buffer: Buffer | undefined): RanLine {
  const ran = lineKeptFor(buffer);
  if (!ran) throw new LispError("user-error", "This buffer shows no output of a line");
  return ran;
}

export function bufferOfLine(buffers: readonly Buffer[], line: string): Buffer | undefined {
  return buffers.find((buffer) => ranLines.get(buffer)?.line === line);
}
