export const lineRunTimeLimitMs = 10_000;
export const lineRunByteLimit = 200_000;

export type LineEnd =
  { how: "ended"; exitCode: number } | { how: "stoppedAtTheTimeLimit" } | { how: "cut" };

export type LineRun =
  { ran: true; output: string; end: LineEnd } | { ran: false; reason: "notConnected" };
