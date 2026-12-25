import type { OutputLine } from "./rendered-output";

export function longestLineOf(lines: readonly OutputLine[]): number {
  return lines.reduce((longest, line) => Math.max(longest, lengthOf(line)), 0);
}

function lengthOf(line: OutputLine): number {
  return line.reduce((length, run) => length + run.text.length, 0);
}
