import {
  linesByteLimit,
  linesLimit,
  linesTimeLimitMs,
  type LinesReading,
} from "../../../shared/lines";
import type { SessionId } from "../../../shared/protocol";
import { RequestFailed, type Connection } from "../connection/connection";
import { errorWithMessage } from "../lisp/errors";

export const roomForTheWayMs = 15_000;

export async function linesPrintedBy(
  connection: Pick<Connection, "request">,
  sessionId: SessionId,
  line: string,
): Promise<string[]> {
  const reading = await readingOf(connection, sessionId, line);
  if (reading.read) return reading.lines;
  throw errorWithMessage("error", whyThereAreNoLines(reading, line));
}

async function readingOf(
  connection: Pick<Connection, "request">,
  sessionId: SessionId,
  line: string,
): Promise<LinesReading> {
  try {
    const answer = await connection.request(
      { type: "readLines", sessionId, line },
      linesTimeLimitMs + roomForTheWayMs,
    );
    return answer.reading;
  } catch (error) {
    if (!(error instanceof RequestFailed)) throw error;
    throw errorWithMessage("error", `No answer for ${line}: ${error.message}`);
  }
}

function whyThereAreNoLines(reading: Extract<LinesReading, { read: false }>, line: string): string {
  switch (reading.reason) {
    case "failed":
      return reading.said === ""
        ? `No message and status ${reading.exitCode} from ${line}`
        : `${reading.said} (status ${reading.exitCode} from ${line})`;
    case "timedOut":
      return `No end within ${linesTimeLimitMs / 1000} seconds for ${line}`;
    case "tooManyLines":
      return `More than ${linesLimit} lines from ${line}`;
    case "tooManyBytes":
      return `More than ${linesByteLimit / 1_000_000} MB from ${line}`;
  }
}
