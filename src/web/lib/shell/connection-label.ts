import type { ConnectionStatus } from "../connection/connection";

export function connectionLabel(status: ConnectionStatus, now: number): string {
  switch (status.kind) {
    case "open":
      return "Connected";
    case "connecting":
      return "Connecting…";
    case "waiting": {
      const seconds = Math.max(0, Math.ceil((status.retryAt - now) / 1000));
      return seconds > 0 ? `Not connected, retrying in ${seconds}s` : "Not connected";
    }
    case "loggedOut":
      return "Logged out";
    case "stopped":
      return "Not connected";
  }
}
