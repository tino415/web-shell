import { lineRunTimeLimitMs, type LineRun } from "../../../shared/line-run";
import { RequestFailed, type Connection } from "../connection/connection";
import { notConnected } from "../files/not-connected";
import { errorWithMessage } from "../lisp/errors";
import type { RanLine } from "./ran-line";
import { roomForTheWayMs } from "./shell-lines";

export type FinishedRun = Extract<LineRun, { ran: true }>;

export async function lineRunOn(
  connection: Pick<Connection, "request">,
  ran: RanLine,
): Promise<FinishedRun> {
  const run = await answerOf(connection, ran);
  if (!run.ran) throw errorWithMessage("error", notConnected);
  return run;
}

async function answerOf(
  connection: Pick<Connection, "request">,
  { line, targetId, path }: RanLine,
): Promise<LineRun> {
  try {
    const answer = await connection.request(
      { type: "runLine", targetId, path, line },
      lineRunTimeLimitMs + roomForTheWayMs,
    );
    return answer.run;
  } catch (error) {
    if (!(error instanceof RequestFailed)) throw error;
    throw errorWithMessage("error", `No answer for ${line}: ${error.message}`);
  }
}
