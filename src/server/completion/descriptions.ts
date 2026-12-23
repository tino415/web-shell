import type { Candidate } from "../../shared/completion";
import { quoteWord } from "../../shared/shell";
import type { HelpSource } from "./helpPages";
import type { HelpFlag, HelpPage } from "./helpText";
import { Deadline, type LayerRequest } from "./layer";

export async function withHelp(
  request: LayerRequest,
  help: { source: HelpSource; timeLimitMs: number },
  candidates: Candidate[],
): Promise<Candidate[]> {
  const { context, deadline } = request;
  const [program] = context.commandWords;
  const wantsFlags = wantsFlagsFromHelp(request, candidates);
  const wantsDescriptions = candidates.some(
    (candidate) => isWorthDescribing(candidate) && describableByHelp(candidate, context.wordIndex),
  );
  if (program === undefined || !(wantsFlags || wantsDescriptions)) return candidates;
  const helpDeadline = new Deadline(
    Math.min(help.timeLimitMs, deadline.remainingMs() - marginForTheAnswerMs),
  );
  const page = await helpDeadline.race(help.source.pageFor(request, program), null);
  if (page === null || !describesWordsBefore(page, context.commandWords)) return candidates;
  const described = describedBy(candidates, helpDescriptions(page, context.wordIndex));
  return wantsFlags ? [...described, ...flagCandidates(page, context.word.unquoted)] : described;
}

const marginForTheAnswerMs = 50;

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

function describableByHelp(candidate: Candidate, wordIndex: number): boolean {
  return candidate.kind === "flag" || wordIndex === 1;
}

function wantsFlagsFromHelp(request: LayerRequest, candidates: readonly Candidate[]): boolean {
  return (
    request.context.word.unquoted.startsWith("-") && !candidates.some(({ kind }) => kind === "flag")
  );
}

function describesWordsBefore(page: HelpPage, commandWords: readonly string[]): boolean {
  return !commandWords.slice(1).some((word) => page.subcommands.has(word));
}

function helpDescriptions(page: HelpPage, wordIndex: number): Map<string, string> {
  const flags = page.flags.flatMap(({ name, description }) =>
    description === undefined ? [] : [[name, description] as const],
  );
  const subcommands = wordIndex === 1 ? [...page.subcommands] : [];
  return new Map([...subcommands, ...flags]);
}

function flagCandidates(page: HelpPage, typed: string): Candidate[] {
  const seen = new Set<string>();
  return page.flags
    .filter(({ name }) => name.startsWith(typed) && !seen.has(name) && seen.add(name))
    .map(flagCandidate);
}

function flagCandidate(flag: HelpFlag): Candidate {
  const attached = flag.value === "attached";
  const label = attached ? `${flag.name}=` : flag.name;
  return {
    insertText: quoteWord(label),
    label,
    ...(flag.description === undefined ? {} : { description: flag.description }),
    kind: "flag",
    source: "help",
    appendSpace: !attached,
  };
}
