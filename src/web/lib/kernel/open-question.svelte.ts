import { longestCommonPrefix } from "./completion";
import type { ActiveMinibuffer, Candidate, MinibufferRequest } from "./contract";
import { failureText } from "./failures";

export class OpenQuestion {
  protected input = $state("");
  protected selected = $state(-1);
  private candidates = $state.raw<readonly Candidate[]>([]);
  private generation = 0;

  constructor(
    private readonly request: MinibufferRequest,
    private readonly say: (text: string) => void,
  ) {
    this.input = request.initial ?? "";
  }

  get active(): ActiveMinibuffer {
    return {
      prompt: this.request.prompt,
      input: this.input,
      candidates: this.candidates,
      selected: this.selected,
      takesOnlyAListedName: this.request.requireMatch === true && this.offersNames,
    };
  }

  get offersNames(): boolean {
    return this.request.completion !== undefined;
  }

  get canComplete(): boolean {
    return this.offersNames && !this.candidates.some(({ value }) => value === this.input);
  }

  get answer(): string | undefined {
    if (!this.request.requireMatch) return this.textInUse;
    const listed =
      this.candidates[this.selected] ??
      this.candidates.find(({ value }) => value === this.input) ??
      this.candidates[0];
    return listed?.value;
  }

  protected get textInUse(): string {
    return this.candidates[this.selected]?.value ?? this.input;
  }

  setInput(text: string): void {
    this.input = text;
    this.selected = -1;
    this.askForCandidates();
  }

  moveSelection(delta: number): void {
    if (this.candidates.length === 0) return;
    this.selected = stepAround(this.selected, delta, this.candidates.length);
  }

  complete(): void {
    const common = longestCommonPrefix(this.candidates.map(({ value }) => value));
    if (common.length > this.input.length) this.setInput(common);
    else if (this.candidates.length === 1) this.setInput(this.candidates[0]!.value);
  }

  askForCandidates(): void {
    const source = this.request.completion;
    if (!source) return;
    const generation = ++this.generation;
    const isCurrent = () => this.generation === generation;
    let answer: ReturnType<typeof source>;
    try {
      answer = source(this.input);
    } catch (error) {
      this.say(failureText(error));
      return;
    }
    if (answer instanceof Promise) {
      this.candidates = this.candidates.filter(({ value }) => isOneStepFrom(this.input, value));
      answer.then(
        (candidates) => {
          if (isCurrent()) this.showCandidates(candidates);
        },
        (error: unknown) => {
          if (isCurrent()) this.say(failureText(error));
        },
      );
    } else {
      this.showCandidates(answer);
    }
  }

  close(): void {
    this.generation += 1;
  }

  private showCandidates(candidates: readonly Candidate[]): void {
    this.candidates = candidates;
    this.selected = -1;
  }
}

export function stepAround(from: number, delta: number, count: number): number {
  const start = from === -1 && delta < 0 ? count : from;
  return (((start + delta) % count) + count) % count;
}

function isOneStepFrom(input: string, value: string): boolean {
  const goesInsideAnotherFolder = value.slice(input.length, -1).includes("/");
  return value.startsWith(input) && !goesInsideAnotherFolder;
}
