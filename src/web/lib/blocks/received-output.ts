import { keptOutputLength } from "../../../shared/output-limit";

export interface ReceivedOutput {
  data: string;
  end: number;
  cut: boolean;
}

export const nothingReceived: ReceivedOutput = { data: "", end: 0, cut: false };

export interface OutputChunk {
  offset: number;
  data: string;
}

export interface Received {
  output: ReceivedOutput;
  appended: string;
}

export function receiveChunk(
  output: ReceivedOutput,
  chunk: OutputChunk,
  capacity = keptOutputLength,
): Received {
  const chunkEnd = chunk.offset + chunk.data.length;
  if (chunkEnd <= output.end) return { output, appended: "" };
  const appended =
    chunk.offset > output.end ? chunk.data : chunk.data.slice(output.end - chunk.offset);
  const whole = output.data + appended;
  const kept = keepTail(whole, capacity);
  return {
    output: {
      data: kept,
      end: chunkEnd,
      cut: output.cut || chunk.offset > output.end || kept.length < whole.length,
    },
    appended,
  };
}

function keepTail(data: string, capacity: number): string {
  if (data.length <= capacity) return data;
  return data.slice(cutOutsideEscapeSequence(data, data.length - capacity));
}

const longestSequenceToMend = 64;
const escapeSequence = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[^[\]])/y;

function cutOutsideEscapeSequence(data: string, cut: number): number {
  const windowStart = Math.max(0, cut - longestSequenceToMend);
  const escapeInWindow = data.slice(windowStart, cut).lastIndexOf("\x1b");
  if (escapeInWindow === -1) return cut;
  escapeSequence.lastIndex = windowStart + escapeInWindow;
  if (escapeSequence.exec(data) === null) return cut;
  return Math.max(cut, escapeSequence.lastIndex);
}
