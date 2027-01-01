export const linesLimit = 1000;
export const linesByteLimit = 1_000_000;
export const linesTimeLimitMs = 10_000;

export type LinesReading =
  | { read: true; lines: string[] }
  | { read: false; reason: "failed"; exitCode: number; said: string }
  | { read: false; reason: "timedOut" | "tooManyLines" | "tooManyBytes" };
