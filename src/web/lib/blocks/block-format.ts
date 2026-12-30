import type { BlockState } from "../../../shared/protocol";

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
