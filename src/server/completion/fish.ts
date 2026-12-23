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
      argv: ["fish", "--no-config", "-c", completeScript, line],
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
  return completions
    .filter(
      ({ value, description }) =>
        value.startsWith(typed) && (value.startsWith("-") || description !== undefined),
    )
    .map(({ value, description }) => ({
      insertText: quoteWord(value),
      label: value,
      ...(description === undefined ? {} : { description }),
      kind: bashWordKind(value, wordIndex),
      source: "fish",
      appendSpace: !/[=/]$/.test(value),
    }));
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

// Without its configuration fish loads no completions at all, and the user's
// config.fish may be slow or print; the paths are set to fish's own defaults.
const completeScript = [
  "set fish_function_path $__fish_config_dir/functions $__fish_sysconf_dir/functions $__fish_data_dir/functions",
  "set fish_complete_path $__fish_config_dir/completions $__fish_sysconf_dir/completions $__fish_data_dir/vendor_completions.d $__fish_data_dir/completions $__fish_user_data_dir/generated_completions",
  "complete --do-complete=$argv[1]",
].join("\n");
