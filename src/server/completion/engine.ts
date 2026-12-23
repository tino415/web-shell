import {
  emptyCompletion,
  type Candidate,
  type CompletionRequest,
  type CompletionResult,
} from "../../shared/completion";
import type { SessionId } from "../../shared/protocol";
import { completionContext, type CompletionContext } from "../../shared/shell";
import type { Target } from "../target/target";
import { argumentCandidates } from "./arguments";
import { commandCandidates } from "./commands";
import type { Completer } from "./completer";
import { describedBy, withHelp } from "./descriptions";
import { fileCandidates } from "./files";
import { fishCompletions, fishDescriptions } from "./fish";
import { HelpPages, type HelpSource } from "./helpPages";
import { Deadline, type LayerRequest } from "./layer";
import { rankByUse, type UsageRanking } from "./ranking";
import { variableCandidates } from "./variables";

export interface CompleterOptions {
  ranking?: UsageRanking;
  help?: HelpSource;
  timeLimitMs?: number;
  programTimeLimitMs?: number;
  fishTimeLimitMs?: number;
  helpTimeLimitMs?: number;
  cacheLifetimeMs?: number;
}

type Settings = Required<Omit<CompleterOptions, "ranking">> & Pick<CompleterOptions, "ranking">;

type ReplaceRange = Pick<CompletionResult, "replaceStart" | "replaceEnd">;

const mostCandidates = 500;

export function createCompleter(options: CompleterOptions = {}): Completer {
  return new CompletionEngine({
    help: new HelpPages(),
    timeLimitMs: 4_000,
    programTimeLimitMs: 2_000,
    fishTimeLimitMs: 1_000,
    helpTimeLimitMs: 3_000,
    cacheLifetimeMs: 2_000,
    ...options,
  });
}

class CompletionEngine implements Completer {
  readonly #settings: Settings;
  readonly #inFlight = new Map<string, Promise<CompletionResult>>();
  readonly #recent: RecentAnswers;

  constructor(settings: Settings) {
    this.#settings = settings;
    this.#recent = new RecentAnswers(settings.cacheLifetimeMs);
  }

  complete(
    target: Target,
    sessionId: SessionId,
    request: CompletionRequest,
  ): Promise<CompletionResult> {
    return this.#sharedAnswer(target, sessionId, request).catch(() =>
      emptyCompletion(request.cursor),
    );
  }

  async #sharedAnswer(
    target: Target,
    sessionId: SessionId,
    request: CompletionRequest,
  ): Promise<CompletionResult> {
    const key = JSON.stringify([target.summary().id, sessionId, request.line, request.cursor]);
    const pending = this.#inFlight.get(key);
    if (pending) return pending;
    const answer = this.#answer(target, sessionId, request).finally(() =>
      this.#inFlight.delete(key),
    );
    this.#inFlight.set(key, answer);
    return answer;
  }

  async #answer(
    target: Target,
    sessionId: SessionId,
    request: CompletionRequest,
  ): Promise<CompletionResult> {
    const context = completionContext(request.line, request.cursor);
    const range = replaceRange(context, request.line);
    if (!hasLayer(context)) return emptyCompletion(range.replaceEnd);
    const deadline = new Deadline(this.#settings.timeLimitMs);
    const cwd = await deadline.race(target.sessionCwd(sessionId), null);
    const layerRequest = { target, sessionId, cwd, context, deadline };
    const key = recentAnswerKey(layerRequest);
    const remembered = this.#recent.get(key);
    if (remembered) return finished(range, remembered);
    const candidates = await deadline.race(this.#candidates(layerRequest), null);
    if (candidates === null) return emptyCompletion(range.replaceEnd);
    if (!deadline.hasPassed()) this.#recent.set(key, candidates);
    return finished(range, candidates);
  }

  async #candidates(request: LayerRequest): Promise<Candidate[]> {
    return unique(await this.#layer(request));
  }

  #layer(request: LayerRequest): Promise<Candidate[]> {
    const { context } = request;
    switch (context.position) {
      case "command":
        return commandCandidates(request, this.#settings.ranking);
      case "argument":
        return this.#argumentCandidates(request);
      case "variable":
        return variableCandidates(request);
      case "redirect-target":
        return fileCandidates(request, { path: context.word.unquoted });
      case "none":
        return context.assignmentValue
          ? fileCandidates(request, { path: context.assignmentValue.unquoted })
          : Promise.resolve([]);
    }
  }

  async #argumentCandidates(request: LayerRequest): Promise<Candidate[]> {
    const { programTimeLimitMs, fishTimeLimitMs } = this.#settings;
    const timesFollowed = this.#timesFollowed(request);
    const fish = fishCompletions(request, fishTimeLimitMs);
    const found = await argumentCandidates(request, programTimeLimitMs, fish);
    const fromFish = describedBy(unique(found), fishDescriptions(await fish));
    const { help, helpTimeLimitMs } = this.#settings;
    const fromHelp = await withHelp(
      request,
      { source: help, timeLimitMs: helpTimeLimitMs },
      fromFish,
    );
    return rankByUse(fromHelp, await timesFollowed);
  }

  #timesFollowed(request: LayerRequest): Promise<ReadonlyMap<string, number>> {
    const { target, context, deadline } = request;
    const { ranking } = this.#settings;
    if (ranking === undefined) return Promise.resolve(new Map());
    const counted = ranking.timesFollowed(target.summary().id, context.commandWords);
    return deadline.race(counted, new Map<string, number>());
  }
}

function hasLayer(context: CompletionContext): boolean {
  return context.position !== "none" || context.assignmentValue !== undefined;
}

function replaceRange(context: CompletionContext, line: string): ReplaceRange {
  const { word, assignmentValue } = context;
  if (context.position === "none" && assignmentValue) {
    return { replaceStart: assignmentValue.start, replaceEnd: assignmentValue.end };
  }
  const closingBraceFollows =
    context.position === "variable" && word.raw.startsWith("${") && line[word.end] === "}";
  return { replaceStart: word.start, replaceEnd: word.end + (closingBraceFollows ? 1 : 0) };
}

function finished(range: ReplaceRange, candidates: Candidate[]): CompletionResult {
  return {
    ...range,
    candidates: candidates.slice(0, mostCandidates),
    truncated: candidates.length > mostCandidates,
  };
}

function unique(candidates: Candidate[]): Candidate[] {
  const seen = new Set<string>();
  return candidates.filter(({ insertText }) => !seen.has(insertText) && seen.add(insertText));
}

function recentAnswerKey(request: LayerRequest): string | null {
  const { target, sessionId, cwd, context } = request;
  if (cwd === null) return null;
  const { position, commandLine } = context;
  return JSON.stringify([target.summary().id, sessionId, cwd, position, commandLine]);
}

class RecentAnswers {
  readonly #lifetimeMs: number;
  readonly #answers = new Map<string, { at: number; candidates: Candidate[] }>();

  constructor(lifetimeMs: number) {
    this.#lifetimeMs = lifetimeMs;
  }

  get(key: string | null): Candidate[] | undefined {
    this.#forgetExpired();
    return key === null ? undefined : this.#answers.get(key)?.candidates;
  }

  set(key: string | null, candidates: Candidate[]): void {
    if (key === null || this.#lifetimeMs <= 0) return;
    this.#answers.set(key, { at: Date.now(), candidates });
  }

  #forgetExpired(): void {
    for (const [key, answer] of this.#answers) {
      if (Date.now() - answer.at > this.#lifetimeMs) this.#answers.delete(key);
    }
  }
}
