import type { Candidate } from "../../shared/completion";
import type { SessionId } from "../../shared/protocol";
import type { Target } from "../target/target";
import type { Deadline } from "./layer";

export interface DescriptionQuestion {
  commandWords: readonly string[];
  labels: readonly string[];
}

export interface DescriptionSource {
  describe(
    target: Target,
    sessionId: SessionId,
    question: DescriptionQuestion,
  ): Promise<ReadonlyMap<string, string>>;
}

export const noDescriptions: DescriptionSource = {
  describe: async () => new Map(),
};

export async function withDescriptions(
  source: DescriptionSource,
  asked: { target: Target; sessionId: SessionId; commandWords: string[]; deadline: Deadline },
  candidates: Candidate[],
): Promise<Candidate[]> {
  const undescribed = candidates.filter(isWorthDescribing).map(({ label }) => label);
  if (undescribed.length === 0) return candidates;
  const descriptions = await asked.deadline.race(
    source.describe(asked.target, asked.sessionId, {
      commandWords: asked.commandWords,
      labels: undescribed,
    }),
    new Map<string, string>(),
  );
  if (descriptions.size === 0) return candidates;
  return candidates.map((candidate) => {
    const description = isWorthDescribing(candidate)
      ? descriptions.get(candidate.label)
      : undefined;
    return description === undefined ? candidate : { ...candidate, description };
  });
}

export function describedBy(
  candidates: Candidate[],
  descriptions: ReadonlyMap<string, string>,
): Candidate[] {
  if (descriptions.size === 0) return candidates;
  return candidates.map((candidate) => {
    if (!isWorthDescribing(candidate)) return candidate;
    const description =
      descriptions.get(candidate.label) ?? descriptions.get(candidate.label.replace(/=$/, ""));
    return description === undefined ? candidate : { ...candidate, description };
  });
}

function isWorthDescribing(candidate: Candidate): boolean {
  return (
    candidate.description === undefined &&
    (candidate.kind === "flag" || candidate.kind === "subcommand" || candidate.kind === "command")
  );
}
