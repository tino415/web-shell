import type { Candidate } from "../../shared/completion";
import { askBashCompletion, bashCompletionCandidates } from "./bashCompletion";
import { isCobraCompletionFunction, programCandidates } from "./cobra";
import { fileCandidates } from "./files";
import type { LayerRequest } from "./layer";
import { splitAtWordbreak } from "./paths";

export async function argumentCandidates(
  request: LayerRequest,
  programTimeLimitMs: number,
): Promise<Candidate[]> {
  const answer = await askBashCompletion(request);
  if (answer === null) return filesForWord(request);
  const program = request.context.commandWords[0] ?? "";
  if (isCobraCompletionFunction(answer.completionFunction, program)) {
    const fromProgram = await programCandidates(request, programTimeLimitMs);
    if (fromProgram !== null) return fromProgram;
  }
  const candidates = await bashCompletionCandidates(request, answer);
  if (candidates.length > 0 || !answer.fallBackToFiles) return candidates;
  return filesForWord(request);
}

function filesForWord(request: LayerRequest): Promise<Candidate[]> {
  const { prefix, rest } = splitAtWordbreak(request.context.word.unquoted);
  return fileCandidates(request, { path: rest, insertPrefix: prefix });
}
