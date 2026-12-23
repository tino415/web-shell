import type { Candidate, CandidateKind } from "../../shared/completion";
import { quoteWord } from "../../shared/shell";
import { fileCandidates, type FileFilter } from "./files";
import type { LayerRequest } from "./layer";

export const cobraDirective = {
  error: 1,
  noSpace: 2,
  noFileCompletion: 4,
  filterFileExtension: 8,
  filterDirectories: 16,
  keepOrder: 32,
} as const;

export interface CobraCompletion {
  value: string;
  description?: string;
}

export interface CobraAnswer {
  completions: CobraCompletion[];
  directive: number;
}

export interface CobraFiles {
  path: string;
  insertPrefix: string;
  filter: FileFilter;
}

export interface CobraCandidates {
  candidates: Candidate[];
  files: CobraFiles | null;
}

export function isCobraCompletionFunction(name: string | null, program: string): boolean {
  return name !== null && name === `__start_${program.slice(program.lastIndexOf("/") + 1)}`;
}

export async function programCandidates(
  request: LayerRequest,
  timeLimitMs: number,
): Promise<Candidate[] | null> {
  const { context } = request;
  const [program, ...wordsAfterProgram] = context.commandWords;
  if (program === undefined) return null;
  const output = await askProgram(request, timeLimitMs, [
    program,
    ...wordsAfterProgram,
    context.word.unquoted,
  ]);
  if (output === null) return null;
  const [main = "", help = ""] = output.split(answerSeparator);
  const answer = parseCobraAnswer(main);
  if (answer === null || answer.directive & cobraDirective.error) return null;
  const subcommands = new Set(parseCobraAnswer(help)?.completions.map(({ value }) => value));
  const { candidates, files } = cobraCandidates(answer, context.word.unquoted, subcommands);
  if (files === null) return candidates;
  const { path, insertPrefix, filter } = files;
  return [...candidates, ...(await fileCandidates(request, { path, insertPrefix }, filter))];
}

export function parseCobraAnswer(output: string): CobraAnswer | null {
  const lines = output.split("\n").map((line) => line.replace(/\r$/, ""));
  while (lines.at(-1) === "") lines.pop();
  const directive = /^:(\d+)$/.exec(lines.pop() ?? "")?.[1];
  if (directive === undefined) return null;
  return {
    directive: Number(directive),
    completions: lines.filter(isCompletionLine).map(completionOf),
  };
}

export function cobraCandidates(
  answer: CobraAnswer,
  typed: string,
  subcommands: ReadonlySet<string>,
): CobraCandidates {
  const flagValue = /^(-[^=]*=)(.*)$/s.exec(typed);
  const insertPrefix = flagValue?.[1] ?? "";
  const path = flagValue?.[2] ?? typed;
  const values = answer.completions.map(({ value }) => value);
  if (answer.directive & cobraDirective.filterFileExtension) {
    return { candidates: [], files: { path, insertPrefix, filter: { extensions: values } } };
  }
  if (answer.directive & cobraDirective.filterDirectories) {
    const within = values.length === 1 ? values[0] : undefined;
    return {
      candidates: [],
      files: { path, insertPrefix, filter: { directoriesOnly: true, within } },
    };
  }
  const candidates = answer.completions
    .filter(({ value }) => value.startsWith(path))
    .map((completion) => candidateOf(completion, insertPrefix, answer.directive, subcommands));
  const filesAllowed = !(answer.directive & cobraDirective.noFileCompletion);
  return {
    candidates,
    files: candidates.length === 0 && filesAllowed ? { path, insertPrefix, filter: {} } : null,
  };
}

const answerSeparator = "\n\x1e\n";

const askBothScript = [
  'program=$1; shift; "$program" __complete "$@"; status=$?',
  "printf '\\n\\036\\n'",
  '"$program" __complete help "${@:1:$#-1}" "" 2>/dev/null',
  "exit $status",
].join("\n");

async function askProgram(
  request: LayerRequest,
  timeLimitMs: number,
  words: string[],
): Promise<string | null> {
  const { target, sessionId, deadline } = request;
  const run = await deadline.race(
    target.capture({
      argv: ["bash", "--noprofile", "--norc", "-c", askBothScript, "web-shell-cobra", ...words],
      sessionId,
      timeoutMs: Math.min(timeLimitMs, deadline.remainingMs()),
      maxBytes: 1_000_000,
    }),
    null,
  );
  if (run === null || run.timedOut || run.exitCode !== 0) return null;
  return run.stdout;
}

const activeHelpMarker = "_activeHelp_ ";

function isCompletionLine(line: string): boolean {
  return line !== "" && !line.startsWith("\t") && !line.startsWith(activeHelpMarker);
}

function completionOf(line: string): CobraCompletion {
  const tab = line.indexOf("\t");
  if (tab < 0) return { value: line };
  const description = line.slice(tab + 1).trim();
  return { value: line.slice(0, tab), ...(description === "" ? {} : { description }) };
}

function candidateOf(
  completion: CobraCompletion,
  insertPrefix: string,
  directive: number,
  subcommands: ReadonlySet<string>,
): Candidate {
  const text = insertPrefix + completion.value;
  return {
    insertText: quoteWord(text),
    label: text,
    ...(completion.description === undefined ? {} : { description: completion.description }),
    kind: cobraKind(completion.value, insertPrefix, subcommands),
    source: "program",
    appendSpace: !(directive & cobraDirective.noSpace) && !/[=/]$/.test(text),
  };
}

function cobraKind(
  value: string,
  insertPrefix: string,
  subcommands: ReadonlySet<string>,
): CandidateKind {
  if (insertPrefix !== "") return "value";
  if (value.startsWith("-")) return "flag";
  return subcommands.has(value) ? "subcommand" : "value";
}
