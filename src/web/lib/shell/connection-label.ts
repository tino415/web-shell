import type { ConnectionStatus } from "../connection/connection";

export function connectionLabel(status: ConnectionStatus): string {
  switch (status.kind) {
    case "open":
      return "Connected";
    case "connecting":
      return "Connecting…";
    case "loggedOut":
      return "Logged out";
    case "waiting":
    case "stopped":
      return "Not connected";
  }
}

export function unreachableSentence(status: ConnectionStatus, now: number): string {
  const seconds = status.kind === "waiting" ? Math.ceil((status.retryAt - now) / 1000) : 0;
  return seconds > 0
    ? `Cannot reach the server. Trying again in ${seconds}s.`
    : "Cannot reach the server. Trying again…";
}
