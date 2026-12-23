import type { TargetStatus, TargetSummary } from "../../../shared/machine";

export interface MachineStatus {
  state: TargetStatus;
  words: string;
  failure?: string;
}

const wordsFor: Record<TargetStatus, string> = {
  disconnected: "Not connected",
  connecting: "Connecting…",
  connected: "Connected",
  failed: "Could not connect",
};

const unknownFailure = "The machine could not be reached.";

export function machineStatus(
  target: TargetSummary,
  starting = false,
  startFailure?: string,
): MachineStatus {
  if (starting) return { state: "connecting", words: wordsFor.connecting };
  if (target.status === "failed") {
    return {
      state: "failed",
      words: wordsFor.failed,
      failure: target.failure ?? startFailure ?? unknownFailure,
    };
  }
  return {
    state: target.status,
    words: wordsFor[target.status],
    ...(startFailure === undefined ? {} : { failure: startFailure }),
  };
}
