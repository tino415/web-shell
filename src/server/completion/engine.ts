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
import { commandCandidates, type CommandRanking } from "./commands";
import type { Completer } from "./completer";
import { noDescriptions, withDescriptions, type DescriptionSource } from "./descriptions";
import { fileCandidates } from "./files";
import { Deadline, type LayerRequest } from "./layer";
import { variableCandidates } from "./variables";

export interface CompleterOptions {
  ranking?: CommandRanking;
  descriptions?: DescriptionSource;
  timeLimitMs?: number;
  programTimeLimitMs?: number;
  cacheLifetimeMs?: number;
}

export type ReplaceRange = Pick<CompletionResult, "replaceStart" | "replaceEnd">;

export const mostCandidates = 500;

export function createCompleter(options: CompleterOptions = {}): Completer {
  const settings = {
    descriptions: noDescriptions,
    timeLimitMs: 4_000,
    programTimeLimitMs: 2_000,
    cacheLifetimeMs: 2_000,
    ...options,
  };
  const inFlight = new Map<string, Promise<CompletionResult>>();
  const recent = new RecentAnswers(settings.cacheLifetimeMs);

  async function complete(
    target: Target,
    sessionId: SessionId,
    request: CompletionRequest,
  ): Promise<CompletionResult> {
    const context = completionContext(request.line, request.cursor);
    const range = replaceRange(context, request.line);
    if (!hasLayer(context)) return emptyCompletion(range.replaceEnd);
    const deadline = new Deadline(settings.timeLimitMs);
    const layerRequest = { target, sessionId, context, deadline };
    const key = await recentAnswerKey(layerRequest);
    const remembered = recent.get(key);
    if (remembered) return finished(range, remembered);
    const candidates = await deadline.race(answerOf(layerRequest), null);
    if (candidates === null) return emptyCompletion(range.replaceEnd);
    if (!deadline.hasPassed()) recent.set(key, candidates);
    return finished(range, candidates);
  }

  async function answerOf(request: LayerRequest): Promise<Candidate[]> {
    const candidates = unique(await candidatesOf(request));
    const { target, sessionId, context, deadline } = request;
    return withDescriptions(
      settings.descriptions,
      { target, sessionId, commandWords: context.commandWords, deadline },
      candidates,
    );
  }

  function candidatesOf(request: LayerRequest): Promise<Candidate[]> {
    const { context } = request;
    switch (context.position) {
      case "command":
        return commandCandidates(request, settings.ranking);
      case "argument":
        return argumentCandidates(request, settings.programTimeLimitMs);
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

  return {
    complete(target, sessionId, request) {
      return sharedAnswer(target, sessionId, request).catch(() => emptyCompletion(request.cursor));
    },
  };

  async function sharedAnswer(
    target: Target,
    sessionId: SessionId,
    request: CompletionRequest,
  ): Promise<CompletionResult> {
    const key = JSON.stringify([target.summary().id, sessionId, request.line, request.cursor]);
    const pending = inFlight.get(key);
    if (pending) return pending;
    const answer = complete(target, sessionId, request).finally(() => inFlight.delete(key));
    inFlight.set(key, answer);
    return answer;
  }
}

export function replaceRange(context: CompletionContext, line: string): ReplaceRange {
  const { word } = context;
  if (context.position === "none" && context.assignmentValue) {
    return { replaceStart: context.assignmentValue.start, replaceEnd: context.assignmentValue.end };
  }
  const closingBraceFollows =
    context.position === "variable" && word.raw.startsWith("${") && line[word.end] === "}";
  return { replaceStart: word.start, replaceEnd: word.end + (closingBraceFollows ? 1 : 0) };
}

export function finished(range: ReplaceRange, candidates: Candidate[]): CompletionResult {
  return {
    ...range,
    candidates: candidates.slice(0, mostCandidates),
    truncated: candidates.length > mostCandidates,
  };
}

export function unique(candidates: Candidate[]): Candidate[] {
  const seen = new Set<string>();
  return candidates.filter(({ insertText }) => !seen.has(insertText) && seen.add(insertText));
}

function hasLayer(context: CompletionContext): boolean {
  return context.position !== "none" || context.assignmentValue !== undefined;
}

async function recentAnswerKey(request: LayerRequest): Promise<string | null> {
  const { target, sessionId, context, deadline } = request;
  const cwd = await deadline.race(target.sessionCwd(sessionId), null);
  if (cwd === null) return null;
  return JSON.stringify([
    target.summary().id,
    sessionId,
    cwd,
    context.position,
    context.commandLine,
  ]);
}

class RecentAnswers {
  readonly #lifetimeMs: number;
  readonly #answers = new Map<string, { at: number; candidates: Candidate[] }>();

  constructor(lifetimeMs: number) {
    this.#lifetimeMs = lifetimeMs;
  }

  get(key: string | null): Candidate[] | undefined {
    if (key === null) return undefined;
    const answer = this.#answers.get(key);
    if (answer === undefined) return undefined;
    if (Date.now() - answer.at <= this.#lifetimeMs) return answer.candidates;
    this.#answers.delete(key);
    return undefined;
  }

  set(key: string | null, candidates: Candidate[]): void {
    if (key === null || this.#lifetimeMs <= 0) return;
    this.#answers.set(key, { at: Date.now(), candidates });
    for (const [oldKey, answer] of this.#answers) {
      if (Date.now() - answer.at > this.#lifetimeMs) this.#answers.delete(oldKey);
    }
  }
}
