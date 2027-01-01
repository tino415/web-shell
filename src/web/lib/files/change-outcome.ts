import type { BlockEnd } from "../blocks/block-store.svelte";
import type { WhereNow } from "../text/file-commands";
import { lineNotTaken, shellWasLeft, type Failure } from "./change-failures";

export type LineEnd = BlockEnd | "lost" | "notTaken";

export type Outcome = WorkedOutcome | ReportedOutcome | FailedOutcome;

export interface ArrivedEntries {
  folder: string;
  names: readonly string[];
}

interface WorkedOutcome {
  ended: "worked";
  says: string;
  changedName?: string;
  arrived?: ArrivedEntries;
  whereNow?: WhereNow;
}

export interface ReportedOutcome {
  ended: "inPart";
  report: ChangeReport;
  arrived?: ArrivedEntries;
  whereNow: WhereNow;
}

export type FailedOutcome = { ended: "failed"; whereNow?: WhereNow } & Failure;

export interface ChangeReport {
  heading: string;
  lines: readonly string[];
  why: string;
  stayed: ArrivedEntries;
}

export function failed(failure: Failure): FailedOutcome {
  return { ended: "failed", ...failure };
}

export function whyNotSeen(end: "lost" | "notTaken"): Failure {
  return end === "lost" ? shellWasLeft : lineNotTaken;
}

export function endedWell(end: LineEnd): boolean {
  return typeof end !== "string" && end.exitCode === 0;
}
