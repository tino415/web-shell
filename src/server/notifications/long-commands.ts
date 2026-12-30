import { formatDuration } from "../../shared/duration";
import type { BlockState, BlockSummary, SessionId } from "../../shared/protocol";
import type { ShellNotification } from "../../shared/shell-notification";
import { shortPath } from "../../shared/short-path";
import type { SessionManager } from "../session/session-manager";
import type { Target } from "../target/target";

export interface LongCommandsOptions {
  sessions: Pick<SessionManager, "onEvent" | "targetOfSession">;
  isOnScreen: (sessionId: SessionId) => boolean;
  tell: (notification: ShellNotification, isStillWanted: () => boolean) => Promise<void>;
}

type ExitedState = Extract<BlockState, { status: "exited" }>;

const longCommandMs = 30_000;
const titleLimit = 200;
const pathLimit = 60;

export function tellOfLongCommands({
  sessions,
  isOnScreen,
  tell,
}: LongCommandsOptions): () => void {
  return sessions.onEvent(({ message }) => {
    if (message.type !== "blockExited") return;
    const { block } = message;
    if (block.state.status !== "exited" || isOnScreen(block.sessionId)) return;
    if (block.state.endedAt - block.startedAt < longCommandMs) return;
    const target = sessions.targetOfSession(block.sessionId);
    void tell(notificationOf(block, block.state, target), () => !isOnScreen(block.sessionId));
  });
}

function notificationOf(
  block: BlockSummary,
  state: ExitedState,
  target: Target,
): ShellNotification {
  const { facts, label } = target.summary();
  const folder = cutTo(pathLimit, shortPath(block.cwd, facts?.home, pathLimit));
  return {
    title: cutTo(titleLimit, block.line.replace(/\r\n|[\r\n]/g, " ")),
    body: `${endingOf(state, block.startedAt)}\n${folder} on ${label}`,
    tag: block.id,
    sessionId: block.sessionId,
  };
}

function endingOf({ exitCode, signal, endedAt }: ExitedState, startedAt: number): string {
  const duration = formatDuration(endedAt - startedAt);
  if (signal !== null) return `Killed by ${signal} after ${duration}`;
  if (exitCode === null) return `Ended after ${duration}`;
  return exitCode === 0 ? `Done in ${duration}` : `Exit ${exitCode} after ${duration}`;
}

function cutTo(limit: number, text: string): string {
  const characters = [...text];
  return characters.length <= limit ? text : characters.slice(0, limit - 1).join("") + "…";
}
