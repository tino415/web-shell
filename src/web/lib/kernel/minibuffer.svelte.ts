import { LispError } from "../lisp/contract";
import type { LispValue } from "../lisp/values";
import type {
  ActiveForm,
  ActiveMinibuffer,
  Candidate,
  FormQuestion,
  Minibuffer,
  MinibufferRequest,
} from "./contract";
import { OpenForm } from "./form.svelte";
import { OpenQuestion } from "./open-question.svelte";

export class MinibufferSheet implements Minibuffer {
  private question = $state.raw<OpenQuestion | undefined>(undefined);
  private openForm = $state.raw<OpenForm | undefined>(undefined);
  private resolveRead: (text: string) => void = () => {};
  private reject: (error: unknown) => void = () => {};

  constructor(private readonly say: (text: string) => void) {}

  get active(): ActiveMinibuffer | undefined {
    return this.open?.active;
  }

  get form(): ActiveForm | undefined {
    return this.openForm?.shown;
  }

  read(request: MinibufferRequest): Promise<string> {
    if (this.open) return refusal();
    return new Promise((resolve, reject) => {
      this.resolveRead = resolve;
      this.reject = reject;
      this.question = new OpenQuestion(request, this.say);
      this.question.askForCandidates();
    });
  }

  readForm(title: string, questions: readonly FormQuestion[]): Promise<LispValue[]> {
    if (this.open) return refusal();
    if (questions.length === 0) return Promise.resolve([]);
    return new Promise((resolve, reject) => {
      this.reject = reject;
      this.openForm = new OpenForm(title, questions, this.say, (answers) => {
        this.close();
        resolve(answers);
      });
    });
  }

  setInput(text: string): void {
    this.open?.setInput(text);
  }

  moveSelection(delta: number): void {
    this.open?.moveSelection(delta);
  }

  complete(): void {
    this.open?.complete();
  }

  accept(): void {
    if (this.openForm) this.openForm.accept();
    else if (this.question) this.finish(this.question.answer);
  }

  pick(candidate: Candidate): void {
    if (this.openForm) this.openForm.pick(candidate);
    else if (candidate.continues) this.setInput(candidate.value);
    else this.finish(candidate.value);
  }

  quit(): void {
    if (!this.open) return;
    this.close();
    this.reject(new LispError("quit", "Quit"));
  }

  useField(index: number): void {
    this.openForm?.useField(index);
  }

  useTheFieldBefore(): void {
    this.openForm?.useTheFieldBefore();
  }

  pressButton(index: number, value: string): void {
    this.openForm?.pressButton(index, value);
  }

  unfold(): void {
    this.openForm?.unfold();
  }

  run(): void {
    this.openForm?.run();
  }

  private get open(): OpenQuestion | OpenForm | undefined {
    return this.question ?? this.openForm;
  }

  private finish(answer: string | undefined): void {
    if (answer === undefined) return this.say("No match");
    this.close();
    this.resolveRead(answer);
  }

  private close(): void {
    this.open?.close();
    this.question = undefined;
    this.openForm = undefined;
  }
}

function refusal(): Promise<never> {
  return Promise.reject(
    new LispError("error", "Command attempted to use minibuffer while in minibuffer"),
  );
}
