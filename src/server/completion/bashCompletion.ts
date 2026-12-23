import type { Candidate, CandidateKind } from "../../shared/completion";
import { quoteWord, type CursorWord } from "../../shared/shell";
import type { BashCompletionAnswer } from "../target/target";
import { listDirectory, pathCandidate } from "./files";
import type { LayerRequest } from "./layer";
import { byName, isShownFor, splitPath } from "./paths";

export interface BashWord {
  text: string;
  appendSpace: boolean;
}

type PathKinds = ReadonlyMap<string, "file" | "directory">;

const mostDirectoriesListed = 8;

export function askBashCompletion(request: LayerRequest): Promise<BashCompletionAnswer | null> {
  const { target, sessionId, context, deadline } = request;
  const line = lineForBashCompletion(context.commandLine, context.word, context.commandStart);
  return deadline.race(target.bashComplete(sessionId, line, line.length), null);
}

export async function bashCompletionCandidates(
  request: LayerRequest,
  answer: BashCompletionAnswer,
): Promise<Candidate[]> {
  const words = answer.filenames
    ? bashWords(answer).sort(byName((word) => word.text))
    : bashWords(answer);
  const pathKinds = answer.filenames ? await listedPathKinds(request, words) : new Map();
  const typedBase = splitPath(request.context.word.unquoted).base;
  return words.flatMap((word) => {
    const pathKind = pathKinds.get(withoutTrailingSlash(word.text));
    if (pathKind === undefined) return [wordCandidate(word, request.context.wordIndex)];
    if (!isShownFor(splitPath(withoutTrailingSlash(word.text)).base, typedBase)) return [];
    return [
      pathCandidate(word.text, pathKind === "directory", "bash-completion", "", word.appendSpace),
    ];
  });
}

export function bashWords(answer: BashCompletionAnswer): BashWord[] {
  return answer.words.map((text) => {
    if (answer.nospace && text.endsWith(" ")) return { text: text.slice(0, -1), appendSpace: true };
    return { text, appendSpace: !answer.nospace && !/[=/]$/.test(text) };
  });
}

export function bashWordKind(text: string, wordIndex: number): CandidateKind {
  if (text.startsWith("-")) return "flag";
  return wordIndex === 1 ? "subcommand" : "value";
}

export function lineForBashCompletion(
  commandLine: string,
  word: CursorWord,
  commandStart: number,
): string {
  const wordStart = word.start - commandStart;
  if (wordStart < 0 || !needsSingleQuotes(word.raw)) return commandLine;
  return commandLine.slice(0, wordStart) + openSingleQuoted(word.unquoted);
}

function wordCandidate(word: BashWord, wordIndex: number): Candidate {
  return {
    insertText: quoteWord(word.text),
    label: word.text,
    kind: bashWordKind(word.text, wordIndex),
    source: "bash-completion",
    appendSpace: word.appendSpace,
  };
}

async function listedPathKinds(request: LayerRequest, words: BashWord[]): Promise<PathKinds> {
  const directories = [
    ...new Set(words.map((word) => splitPath(withoutTrailingSlash(word.text)).directory)),
  ].slice(0, mostDirectoriesListed);
  const listings = await Promise.all(
    directories.map(async (directory) => ({
      directory,
      entries: await listDirectory(request, directory),
    })),
  );
  return new Map(
    listings.flatMap(({ directory, entries }) =>
      entries.map(
        (entry) => [directory + entry.name, entry.isDirectory ? "directory" : "file"] as const,
      ),
    ),
  );
}

function withoutTrailingSlash(path: string): string {
  return path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
}

// The library on the target finds no files for a word in double quotes or with a
// backslash escape, while the same word in single quotes works.
function needsSingleQuotes(raw: string): boolean {
  return /["\\]/.test(raw) && !/[$`]/.test(raw);
}

function openSingleQuoted(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}`;
}
