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

export function homeShortened(path: string, home: string | undefined): string {
  if (!home || home === "/") return path;
  if (path === home) return "~";
  return path.startsWith(home + "/") ? "~" + path.slice(home.length) : path;
}

export function shortenMiddle(path: string, maxLength: number): string {
  if (path.length <= maxLength) return path;
  const parts = path.split("/");
  const head = parts[0] === "" ? "/" + (parts[1] ?? "") : parts[0]!;
  const headCount = parts[0] === "" ? 2 : 1;
  const tail: string[] = [];
  for (let index = parts.length - 1; index >= headCount; index--) {
    const candidate = [parts[index]!, ...tail];
    if (tail.length > 0 && `${head}/…/${candidate.join("/")}`.length > maxLength) break;
    tail.unshift(parts[index]!);
  }
  if (tail.length === 0 || tail.length >= parts.length - headCount) {
    const keep = Math.max(1, maxLength - 1);
    return (
      path.slice(0, Math.ceil(keep / 2)) + "…" + path.slice(path.length - Math.floor(keep / 2))
    );
  }
  const shortened = `${head}/…/${tail.join("/")}`;
  return shortened.length <= maxLength ? shortened : "…/" + tail.at(-1)!;
}

function twoDigits(value: number): string {
  return String(value).padStart(2, "0");
}
