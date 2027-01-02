import { randomUUID } from "node:crypto";
import {
  lineRunByteLimit,
  lineRunTimeLimitMs,
  type LineEnd,
  type LineRun,
} from "../../shared/line-run";
import type { CapturedRun, Target } from "../target/target";

const roomForTheTrailer = 64;

export async function lineRunIn(
  target: Pick<Target, "openSession" | "closeSession" | "capture">,
  path: string,
  line: string,
  timeLimitMs = lineRunTimeLimitMs,
): Promise<Extract<LineRun, { ran: true }>> {
  const sessionId = randomUUID();
  const mark = randomUUID();
  await target.openSession(sessionId);
  try {
    const run = await target.capture({
      argv: [
        "bash",
        "--noprofile",
        "--norc",
        "-c",
        runInTheFolder,
        "web-shell-run",
        line,
        path,
        mark,
      ],
      sessionId,
      timeoutMs: timeLimitMs,
      maxBytes: lineRunByteLimit + 1 + roomForTheTrailer,
    });
    return lineRunOf(run, mark);
  } finally {
    await target.closeSession(sessionId).catch(sayThatTheSessionStays);
  }
}

function sayThatTheSessionStays(error: unknown): void {
  const reason = error instanceof Error ? error.message : error;
  console.error("web-shell: could not close the session of a line:", reason);
}

// The second `cat` reads on once the capture has its bytes, so that a line that prints more runs to its end.
// The trap outlives the TERM of the limit, so that a program that ignores it gets the KILL behind it.
const runInTheFolder = `trap 'sleep 5' TERM
{ builtin cd -- "$2" && "$BASH" --noprofile --norc -c -- "$1"; } 2>&1 | { cat; cat >/dev/null; }
printf '\\n%s\\n%s\\n' "$3" "\${PIPESTATUS[0]}"`;

function lineRunOf(run: CapturedRun, mark: string): Extract<LineRun, { ran: true }> {
  const trailer = new RegExp(`\\n${mark}\\n(\\d+)\\n$`).exec(run.stdout);
  if (trailer) {
    const output = run.stdout.slice(0, trailer.index);
    return { ran: true, output, end: { how: "ended", exitCode: Number(trailer[1]) } };
  }
  const output = firstBytesOf(run.stdout, lineRunByteLimit);
  return { ran: true, output, end: endWithoutTrailer(run, output) };
}

function endWithoutTrailer(run: CapturedRun, output: string): LineEnd {
  if (run.timedOut) return { how: "stoppedAtTheTimeLimit" };
  if (output !== run.stdout) return { how: "cut" };
  return { how: "ended", exitCode: run.exitCode };
}

function firstBytesOf(text: string, limit: number): string {
  const bytes = Buffer.from(text);
  if (bytes.length <= limit) return text;
  let end = limit;
  while ((bytes[end]! & 0xc0) === 0x80) end -= 1;
  return bytes.subarray(0, end).toString("utf8");
}
