import type { LispValue } from "../lisp/values";
import type { ActiveForm, ActiveMinibuffer, Candidate, FormField, FormQuestion } from "./contract";
import { failureText } from "./failures";
import { OpenQuestion, stepAround } from "./open-question.svelte";

const fieldsThatFitAPhone = 4;

export class OpenForm {
  private readonly fields: readonly Field[];
  private folded = $state(false);
  private inUse = $state(0);

  constructor(
    private readonly title: string,
    questions: readonly FormQuestion[],
    private readonly say: (text: string) => void,
    private readonly giveBack: (answers: LispValue[]) => void,
  ) {
    this.fields = questions.map((question) => new Field(question, say));
    const needsAnAnswer = questions.some(({ optional }) => !optional);
    const hasOptional = questions.some(({ optional }) => optional);
    this.folded = questions.length > fieldsThatFitAPhone && needsAnAnswer && hasOptional;
    this.moveTo(this.fields.findIndex((field) => !this.isFoldedAway(field)));
  }

  get shown(): ActiveForm {
    return {
      title: this.title,
      fields: this.fields.map((field) => field.shown),
      inUse: this.inUse,
      folded: this.folded,
      canRun: this.fields.every((field) => this.isFoldedAway(field) || field.looksAnswered),
    };
  }

  get active(): ActiveMinibuffer {
    return this.fieldInUse.active;
  }

  accept(): void {
    const next = this.fieldBeside(1);
    if (next === undefined) this.run();
    else this.useField(next);
  }

  run(): void {
    const answers = this.fields.map((field) => (this.isFoldedAway(field) ? null : field.check()));
    const unanswered = answers.indexOf(undefined);
    if (unanswered === -1) this.giveBack(answers as LispValue[]);
    else this.askAgain(unanswered);
  }

  complete(): void {
    if (this.fieldInUse.canComplete) this.fieldInUse.complete();
    else {
      if (this.fieldBeside(1) === undefined) this.unfold();
      this.useFieldBeside(1);
    }
  }

  pick(candidate: Candidate): void {
    this.fieldInUse.setInput(candidate.value);
    if (!candidate.continues) this.useFieldBeside(1);
  }

  setInput(text: string): void {
    this.fieldInUse.setInput(text);
  }

  moveSelection(delta: number): void {
    this.fieldInUse.moveSelection(delta);
  }

  pressButton(index: number, value: string): void {
    this.fields[index]?.press(value);
  }

  unfold(): void {
    this.folded = false;
  }

  useTheFieldBefore(): void {
    this.useFieldBeside(-1);
  }

  useField(index: number): void {
    if (index === this.inUse || !this.fields[index]) return;
    this.fieldInUse.check();
    this.moveTo(index);
  }

  close(): void {
    for (const field of this.fields) field.close();
  }

  private get fieldInUse(): Field {
    return this.fields[this.inUse]!;
  }

  private useFieldBeside(direction: 1 | -1): void {
    const beside = this.fieldBeside(direction);
    if (beside !== undefined) this.useField(beside);
  }

  private fieldBeside(direction: 1 | -1): number | undefined {
    let index = this.inUse + direction;
    while (this.fields[index] && this.isFoldedAway(this.fields[index]!)) index += direction;
    return this.fields[index] ? index : undefined;
  }

  private askAgain(index: number): void {
    this.moveTo(index);
    const { label, wrong } = this.fieldInUse.shown;
    if (wrong === undefined) this.say(`${label} needs an answer`);
  }

  private moveTo(index: number): void {
    this.inUse = index;
    this.fieldInUse.askForCandidates();
  }

  private isFoldedAway(field: Field): boolean {
    return this.folded && field.question.optional;
  }
}

class Field extends OpenQuestion {
  private wrong = $state<string | undefined>(undefined);

  constructor(
    readonly question: FormQuestion,
    say: (text: string) => void,
  ) {
    super(question.request, say);
    if (this.input !== "") this.askForCandidates();
  }

  get shown(): FormField {
    const { label, optional, buttons } = this.question;
    return { label, optional, buttons, input: this.input, wrong: this.wrong };
  }

  get looksAnswered(): boolean {
    return this.wrong === undefined && (this.question.optional || this.textInUse !== "");
  }

  override setInput(text: string): void {
    this.wrong = undefined;
    super.setInput(text);
  }

  override moveSelection(delta: number): void {
    const { buttons } = this.question;
    if (!buttons) return super.moveSelection(delta);
    const pressed = buttons.findIndex(({ value }) => value === this.input);
    const towardsTheEnd = -delta;
    this.setInput(buttons[stepAround(pressed, towardsTheEnd, buttons.length)]!.value);
  }

  press(value: string): void {
    const canBeLeftEmpty = this.question.optional && !this.question.request.initial;
    this.setInput(canBeLeftEmpty && value === this.input ? "" : value);
  }

  check(): LispValue | undefined {
    this.wrong = undefined;
    if (this.textInUse === "") return this.question.optional ? null : undefined;
    const { answer } = this;
    if (answer === undefined) {
      this.wrong = "No match";
      return undefined;
    }
    this.input = answer;
    this.selected = -1;
    try {
      return this.question.valueOf(answer);
    } catch (error) {
      this.wrong = failureText(error);
      return undefined;
    }
  }
}
