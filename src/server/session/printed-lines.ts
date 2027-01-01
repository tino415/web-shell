import { randomUUID } from "node:crypto";
import {
  linesByteLimit,
  linesLimit,
  linesTimeLimitMs,
  type LinesReading,
} from "../../shared/lines";
import type { SessionId } from "../../shared/protocol";
import type { CapturedRun, Target } from "../target/target";

const roomForTheErrors = 4096;

export async function printedLines(
  target: Pick<Target, "capture">,
  sessionId: SessionId,
  line: string,
  timeLimitMs = linesTimeLimitMs,
): Promise<LinesReading> {
  const mark = randomUUID();
  const run = await target.capture({
    argv: [
      "bash",
      "--noprofile",
      "--norc",
      "-c",
      runAndKeepTheErrors,
      "web-shell-lines",
      line,
      mark,
    ],
    sessionId,
    timeoutMs: timeLimitMs,
    maxBytes: linesByteLimit + 1 + roomForTheErrors,
  });
  return readingOf(run, mark);
}

// The outer `cat` holds the output, so that what the line leaves running ends with the time limit.
// The trap outlives the TERM of the limit, so that a program that ignores it gets the KILL behind it.
const runAndKeepTheErrors = `trap 'sleep 5' TERM
{
  exec 3>&1
  errors=$("$BASH" --noprofile --norc -c -- "$1" 2>&1 >&3 3>&- | tail -c 2000; exit "\${PIPESTATUS[0]}")
  status=$?
  exec 3>&-
  if ((status != 0)); then printf '\\n%s\\n%s\\n%s\\n%s\\n' "$2" "$status" "$errors" "$2"; fi
  exit "$status"
} | cat
exit "\${PIPESTATUS[0]}"`;

function readingOf(run: CapturedRun, mark: string): LinesReading {
  const failure = failureBetween(mark, run.stdout);
  if (failure) return failure;
  if (run.timedOut) return { read: false, reason: "timedOut" };
  if (Buffer.byteLength(run.stdout) > linesByteLimit)
    return { read: false, reason: "tooManyBytes" };
  if (run.exitCode !== 0)
    return { read: false, reason: "failed", exitCode: run.exitCode, said: "" };
  const lines = run.stdout.split(/\r?\n/).filter((line) => line !== "");
  if (lines.length > linesLimit) return { read: false, reason: "tooManyLines" };
  return { read: true, lines };
}

function failureBetween(mark: string, stdout: string): LinesReading | undefined {
  const [, failure, rest] = stdout.split(`\n${mark}\n`);
  if (failure === undefined || rest === undefined) return undefined;
  const [status, ...errors] = failure.split(/[\r\n]+/);
  const said = errors.findLast((line) => line.trim() !== "")?.trim() ?? "";
  return { read: false, reason: "failed", exitCode: Number(status), said };
}
