import type { SessionId } from "./protocol";

export interface ShellNotification {
  title: string;
  body: string;
  tag: string;
  sessionId: SessionId | null;
}
