import { LispError } from "../lisp/contract";

export type Failure =
  { kind: "quit" } | { kind: "user-error"; text: string } | { kind: "error"; text: string };

export function failureOf(error: unknown): Failure {
  if (error instanceof LispError && error.condition === "quit") return { kind: "quit" };
  if (error instanceof LispError && error.condition === "user-error") {
    return { kind: "user-error", text: error.message };
  }
  return { kind: "error", text: error instanceof Error ? error.message : String(error) };
}

export function userError(text: string): LispError {
  return new LispError("user-error", text);
}

export function lineOfError(error: unknown, source: string, origin: string): number | undefined {
  if (!(error instanceof LispError) || error.location?.origin !== origin) return undefined;
  return source.slice(0, error.location.start).split("\n").length;
}
