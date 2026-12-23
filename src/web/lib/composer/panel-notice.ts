import type { RequestStatus } from "./latest-request.svelte";

export type PanelNotice = "none" | "slow" | "failed" | "nothing";

export function noticeFor(
  status: RequestStatus,
  offered: { candidates: readonly unknown[] } | null,
): PanelNotice {
  if (offered !== null && offered.candidates.length > 0) return "none";
  if (status === "slow") return "slow";
  if (status === "failed") return "failed";
  if (status === "ready" && offered !== null) return "nothing";
  return "none";
}
