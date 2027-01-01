import { LispError } from "../lisp/contract";
import { longestCommonPrefix } from "./completion";
import type { ActiveMinibuffer, Candidate, Minibuffer, MinibufferRequest } from "./contract";

interface OpenRead {
  request: MinibufferRequest;
  resolve: (text: string) => void;
  reject: (error: unknown) => void;
  generation: number;
}

export class MinibufferSheet implements Minibuffer {
  active = $state.raw<ActiveMinibuffer | undefined>(undefined);
  private open: OpenRead | undefined;

  constructor(private readonly say: (text: string) => void) {}

  read(request: MinibufferRequest): Promise<string> {
    if (this.open) {
      return Promise.reject(
        new LispError("error", "Command attempted to use minibuffer while in minibuffer"),
      );
    }
    return new Promise((resolve, reject) => {
      this.open = { request, resolve, reject, generation: 0 };
      this.active = {
        prompt: request.prompt,
        input: request.initial ?? "",
        candidates: [],
        selected: -1,
        takesOnlyAListedName: request.requireMatch === true && request.completion !== undefined,
      };
      this.askForCandidates();
    });
  }

  setInput(text: string): void {
    if (!this.active) return;
    this.active = { ...this.active, input: text, selected: -1 };
    this.askForCandidates();
  }

  moveSelection(delta: number): void {
    const active = this.active;
    if (!active || active.candidates.length === 0) return;
    const count = active.candidates.length;
    const start = active.selected === -1 ? (delta > 0 ? -1 : count) : active.selected;
    this.active = { ...active, selected: (((start + delta) % count) + count) % count };
  }

  complete(): void {
    const active = this.active;
    if (!active) return;
    const common = longestCommonPrefix(active.candidates.map((candidate) => candidate.value));
    if (common.length > active.input.length) this.setInput(common);
    else if (active.candidates.length === 1) this.setInput(active.candidates[0]!.value);
  }

  accept(): void {
    const active = this.active;
    const open = this.open;
    if (!active || !open) return;
    const selected = active.candidates[active.selected];
    if (!open.request.requireMatch) {
      this.finish(selected?.value ?? active.input);
      return;
    }
    const match =
      selected ??
      active.candidates.find((candidate) => candidate.value === active.input) ??
      active.candidates[0];
    if (match) this.finish(match.value);
    else this.say("No match");
  }

  pick(candidate: Candidate): void {
    if (candidate.continues) this.setInput(candidate.value);
    else this.finish(candidate.value);
  }

  quit(): void {
    const open = this.close();
    open?.reject(new LispError("quit", "Quit"));
  }

  private finish(text: string): void {
    this.close()?.resolve(text);
  }

  private close(): OpenRead | undefined {
    const open = this.open;
    this.open = undefined;
    this.active = undefined;
    return open;
  }

  private askForCandidates(): void {
    const open = this.open;
    const source = open?.request.completion;
    if (!open || !source || !this.active) return;
    const generation = ++open.generation;
    const isCurrent = () => this.open === open && open.generation === generation;
    const showCandidates = (candidates: readonly Candidate[]) => {
      if (isCurrent() && this.active) this.active = { ...this.active, candidates, selected: -1 };
    };
    let answer: ReturnType<typeof source>;
    try {
      answer = source(this.active.input);
    } catch (error) {
      this.say(error instanceof Error ? error.message : String(error));
      return;
    }
    if (answer instanceof Promise) {
      this.keepCandidatesThatFitTheInput();
      answer.then(showCandidates, (error: unknown) => {
        if (isCurrent()) this.say(error instanceof Error ? error.message : String(error));
      });
    } else {
      showCandidates(answer);
    }
  }

  private keepCandidatesThatFitTheInput(): void {
    if (!this.active) return;
    const { input, candidates } = this.active;
    const fitting = candidates.filter(({ value }) => isOneStepFrom(input, value));
    this.active = { ...this.active, candidates: fitting };
  }
}

function isOneStepFrom(input: string, value: string): boolean {
  const goesInsideAnotherFolder = value.slice(input.length, -1).includes("/");
  return value.startsWith(input) && !goesInsideAnotherFolder;
}
