import { LispError } from "../lisp/contract";
import type { LoadFailure } from "./contract";

export type Failure =
  { kind: "quit" } | { kind: "user-error"; text: string } | { kind: "error"; text: string };

export function failureOf(error: unknown): Failure {
  if (error instanceof LispError && error.condition === "quit") return { kind: "quit" };
  if (error instanceof LispError && error.condition === "user-error") {
    return { kind: "user-error", text: error.message };
  }
  return { kind: "error", text: failureText(error) };
}

export function failureText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function userError(text: string): LispError {
  return new LispError("user-error", text);
}

export function loadFailureOf(error: unknown, source: string, origin: string): LoadFailure {
  const failure = failureOf(error);
  const line = lineOfError(error, source, origin);
  const where = line === undefined ? origin : `${origin}:${line}`;
  return {
    text: `${where}: ${failure.kind === "quit" ? "Quit" : failure.text}`,
    line,
    wasQuit: failure.kind === "quit",
  };
}

function lineOfError(error: unknown, source: string, origin: string): number | undefined {
  if (!(error instanceof LispError) || error.location?.origin !== origin) return undefined;
  return source.slice(0, error.location.start).split("\n").length;
}
