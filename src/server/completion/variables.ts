import type { Candidate } from "../../shared/completion";
import type { LayerRequest } from "./layer";

const listVariableNames = "compgen -v";
const variableName = /^[A-Za-z_][A-Za-z0-9_]*$/;

export async function variableCandidates(request: LayerRequest): Promise<Candidate[]> {
  const { target, sessionId, context, deadline } = request;
  const run = await deadline.race(
    target.capture({
      argv: ["bash", "--noprofile", "--norc", "-c", listVariableNames],
      sessionId,
      timeoutMs: deadline.remainingMs(),
      maxBytes: 1_000_000,
    }),
    null,
  );
  if (run === null || run.exitCode !== 0) return [];
  const typed = context.word.unquoted;
  const braced = context.word.raw.startsWith("${");
  return run.stdout
    .split("\n")
    .filter((name) => variableName.test(name) && name.startsWith(typed))
    .map((name) => ({
      insertText: braced ? `\${${name}}` : `$${name}`,
      label: name,
      kind: "variable",
      source: "variables",
      appendSpace: context.word.quote === "none",
    }));
}
