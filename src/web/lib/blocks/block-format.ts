import type { BlockState } from "../../../shared/protocol";

export function formatDuration(ms: number): string {
  const seconds = Math.max(0, ms) / 1000;
  if (seconds < 10) return `${seconds.toFixed(1)}s`;
  if (seconds < 60) return `${Math.floor(seconds)}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${twoDigits(Math.floor(seconds % 60))}s`;
  return `${Math.floor(minutes / 60)}h ${twoDigits(minutes % 60)}m`;
}

export type ExitMark =
  { kind: "running" } | { kind: "succeeded" } | { kind: "failed"; text: string; spoken: string };

export function exitMark(state: BlockState): ExitMark {
  if (state.status === "running") return { kind: "running" };
  if (state.signal !== null) {
    return { kind: "failed", text: state.signal, spoken: `killed by ${state.signal}` };
  }
  if (state.exitCode === 0) return { kind: "succeeded" };
  const code = state.exitCode === null ? "?" : String(state.exitCode);
  return { kind: "failed", text: code, spoken: `exit ${code}` };
}

function twoDigits(value: number): string {
  return String(value).padStart(2, "0");
}
