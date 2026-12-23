import type { BlockSignal } from "../../shared/protocol";

export interface BlockSignalRoute {
  throughAgent(signal: BlockSignal): Promise<SignalOutcome>;
  commandOnMachine(signal: BlockSignal): string[];
}

export type SignalOutcome = "delivered" | "notRunning" | "failed";

export const blockNotRunningExitCode = 3;
export const blockNotRunningMessage = "the block is not running";

const closingSignals: ReadonlySet<BlockSignal> = new Set(["TERM", "HUP", "KILL"]);

export function isClosingSignal(signal: BlockSignal): boolean {
  return closingSignals.has(signal);
}

export interface LauncherWait {
  retryForMs: number;
  intervalMs: number;
}

// A block's launcher names itself to the agent a moment after its terminal opens; a signal sent
// in between is tried again until then.
export const launcherStartWait: LauncherWait = { retryForMs: 2_000, intervalMs: 100 };

export async function deliverOnceLauncherIsUp(
  attempt: () => Promise<SignalOutcome>,
  wait: LauncherWait = launcherStartWait,
): Promise<SignalOutcome> {
  const deadline = Date.now() + wait.retryForMs;
  for (;;) {
    const outcome = await attempt();
    if (outcome !== "notRunning" || Date.now() + wait.intervalMs > deadline) return outcome;
    await delay(wait.intervalMs);
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
