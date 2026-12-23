import type { Candidate } from "../../shared/completion";
import { quoteWord } from "../../shared/shell";
import { bashWordKind } from "./bashCompletion";
import { Deadline, type LayerRequest } from "./layer";

export interface FishCompletion {
  value: string;
  description?: string;
}

export function fishCompletions(
  request: LayerRequest,
  timeLimitMs: number,
): Promise<FishCompletion[]> {
  const { target, sessionId, context, deadline } = request;
  if (!target.summary().facts?.completionSources.fish) return Promise.resolve([]);
  const fishDeadline = new Deadline(Math.min(timeLimitMs, deadline.remainingMs()));
  const line = fishLine(context.commandWords, context.word.unquoted);
  const run = target
    .capture({
      argv: ["sh", "-c", fishInScratch, "web-shell-fish", completeScript, line],
      sessionId,
      timeoutMs: fishDeadline.remainingMs(),
      maxBytes: 1_000_000,
    })
    .then((run) => (run.timedOut || run.exitCode !== 0 ? [] : parseFishCompletions(run.stdout)));
  return fishDeadline.race(run, []);
}

export function fishCandidates(
  completions: readonly FishCompletion[],
  typed: string,
  wordIndex: number,
): Candidate[] {
  return completions.flatMap(({ value, description }): Candidate[] => {
    if (description === undefined || !value.startsWith(typed)) return [];
    return [
      {
        insertText: quoteWord(value),
        label: value,
        description,
        kind: bashWordKind(value, wordIndex),
        source: "fish",
        appendSpace: !/[=/]$/.test(value),
      },
    ];
  });
}

export function fishDescriptions(completions: readonly FishCompletion[]): Map<string, string> {
  return new Map(
    completions.flatMap(({ value, description }) =>
      description === undefined ? [] : [[value, description] as const],
    ),
  );
}

export function fishLine(commandWords: readonly string[], typed: string): string {
  const words = commandWords.map(quoteForFish).join(" ");
  return typed === "" ? `${words} ` : `${words} ${quoteForFish(typed)}`;
}

export function quoteForFish(text: string): string {
  return `'${text.replace(/[\\']/g, (sign) => `\\${sign}`)}'`;
}

export function parseFishCompletions(output: string): FishCompletion[] {
  return output
    .split("\n")
    .filter((line) => line !== "" && !line.startsWith("\t"))
    .map((line) => {
      const tab = line.indexOf("\t");
      if (tab < 0) return { value: line };
      const description = line.slice(tab + 1).trim();
      return { value: line.slice(0, tab), ...(description === "" ? {} : { description }) };
    });
}

// fish creates its folders under the XDG folders it starts with, so it starts in a scratch folder
// that goes with it, and is told where the user's own fish folders are to read their completions.
const fishInScratch = [
  "user_config=${XDG_CONFIG_HOME:-$HOME/.config}/fish",
  "user_data=${XDG_DATA_HOME:-$HOME/.local/share}/fish",
  "scratch=$(mktemp -d) || exit 1",
  `trap 'rm -rf "$scratch"' EXIT`,
  "trap 'exit 1' HUP INT TERM",
  "XDG_CONFIG_HOME=$scratch/config XDG_DATA_HOME=$scratch/data XDG_CACHE_HOME=$scratch/cache " +
    'fish --no-config -c "$1" "$2" "$user_config" "$user_data"',
].join("\n");

// Without its configuration fish loads no completions at all, and the user's
// config.fish may be slow or print; the paths are fish's own defaults, with the user's folders.
const completeScript = [
  "set fish_function_path $argv[2]/functions $__fish_sysconf_dir/functions $__fish_data_dir/functions",
  "set fish_complete_path $argv[2]/completions $__fish_sysconf_dir/completions $__fish_data_dir/vendor_completions.d $__fish_data_dir/completions $argv[3]/generated_completions",
  "complete --do-complete=$argv[1]",
].join("\n");
