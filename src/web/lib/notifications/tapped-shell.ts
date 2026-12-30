import type { SessionId } from "../../../shared/protocol";

export function takeTappedShell(): SessionId | undefined {
  const address = new URL(location.href);
  const sessionId = address.searchParams.get("shell");
  if (sessionId === null) return undefined;
  address.searchParams.delete("shell");
  history.replaceState(history.state, "", address);
  return sessionId || undefined;
}

export function followTappedShells(show: (sessionId: SessionId) => void): () => void {
  const workers = navigator.serviceWorker as ServiceWorkerContainer | undefined;
  const follow = ({ data }: MessageEvent) => {
    if (data?.type === "showShell" && typeof data.sessionId === "string") show(data.sessionId);
  };
  workers?.addEventListener("message", follow);
  return () => workers?.removeEventListener("message", follow);
}
