import type { Candidate } from "../../shared/completion";
import type { BashCompletionAnswer } from "../target/target";
import { askBashCompletion, bashCompletionCandidates } from "./bashCompletion";
import { isCobraCompletionFunction, programCandidates } from "./cobra";
import { fileCandidates } from "./files";
import { fishCandidates, type FishCompletion } from "./fish";
import type { LayerRequest } from "./layer";
import { splitAtWordbreak } from "./paths";

export async function argumentCandidates(
  request: LayerRequest,
  programTimeLimitMs: number,
  askFish: () => Promise<FishCompletion[]>,
): Promise<Candidate[]> {
  const answer = await askBashCompletion(request);
  if (answer === null) return filesForWord(request);
  const program = request.context.commandWords[0] ?? "";
  if (isCobraCompletionFunction(answer.completionFunction, program)) {
    const fromProgram = await programCandidates(request, programTimeLimitMs);
    if (fromProgram !== null) return fromProgram;
  }
  const fromBash = await bashCompletionCandidates(request, answer);
  const { word, wordIndex } = request.context;
  const fromFish = hasOwnSpecification(answer)
    ? []
    : fishCandidates(await askFish(), word.unquoted, wordIndex);
  const candidates = [...fromFish, ...fromBash];
  if (fromBash.length > 0 || !answer.fallBackToFiles) return candidates;
  return [...candidates, ...(await filesForWord(request))];
}

const completionsWithoutSpecification = new Set([
  "_minimal",
  "_comp_complete_minimal",
  "_completion_loader",
  "_comp_complete_load",
]);

function hasOwnSpecification(answer: BashCompletionAnswer): boolean {
  const { completionFunction } = answer;
  return completionFunction !== null && !completionsWithoutSpecification.has(completionFunction);
}

function filesForWord(request: LayerRequest): Promise<Candidate[]> {
  const { prefix, rest } = splitAtWordbreak(request.context.word.unquoted);
  return fileCandidates(request, { path: rest, insertPrefix: prefix });
}
