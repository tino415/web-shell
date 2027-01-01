import { isolateHistory } from "@codemirror/commands";
import type { Buffer, Editor } from "../kernel/contract";
import { promptOf } from "../kernel/parameter-readers";
import {
  readSource,
  readWhatReads,
  type FunctionDescription,
  type LispError,
  type ParameterKind,
  type PartialTree,
  type Span,
  type SyntaxNode,
  type UnreadablePart,
} from "../lisp";
import type { TextPatch } from "../text/contract";
import { requireWritable, userError } from "../text/target";
import type { TextBuffer } from "../text/text-buffer.svelte";
import { textContentOf } from "../text/text-buffers";
import { carryKey, carryKeys } from "./carry-keys";
import { carryMovedKeys } from "./carry-moved-keys";
import {
  addDefinition,
  addParameter,
  newCommandText,
  removeParameter,
  renameDefinition,
  setDoc,
  setOption,
  type NewParameter,
} from "./definition-edits";
import { definitionsOf, describeDefinition } from "./definitions";
import {
  spanKey,
  type Body,
  type Definition,
  type DefinitionParameter,
  type Slot,
  type Step,
  type UnreadableText,
} from "./diagram";
import { showAsDiagram, showAsText } from "./modes";
import { linesNaming, oneName } from "./names";
import { isOneLineOfText, readFromOneLine, writtenOnOneLine } from "./one-line";
import { paletteCandidates } from "./palette";
import { applyPatches } from "./patches";
import { projectSource, type Projection } from "./project-source";
import { textKind } from "./projection";
import { stepsShownIn } from "./shown-calls";
import { replaceSlot } from "./slot-edits";
import { slotTextFor } from "./slot-text";
import {
  canMove,
  deleteStep,
  emptied,
  insertStep,
  movedStepStart,
  moveStep,
  wrapInWhen,
} from "./step-edits";
import type { DiagramStyle } from "./style";
import { styleIn } from "./style-variable.svelte";
import { requiredParameters } from "./template";
import { lineNumberAt, removal } from "./text-layout";
import { canAddTo } from "./tree/tree-rows";
import { bodiesOf } from "./walk";
import { keepingWordsApart } from "./words-apart";

export type Selection =
  | { kind: "step"; step: Step }
  | { kind: "definition"; definition: Definition }
  | { kind: "unreadable"; part: UnreadableText };

const PARAMETER_KINDS: ParameterKind[] = [
  "string",
  "number",
  "boolean",
  "file",
  "directory",
  "buffer",
  "command",
  "function",
  "variable",
  "key",
  "choice",
  "expression",
];

const SYMBOL_KINDS = new Set<ParameterKind>(["command", "function", "variable"]);

const NEW_COMMAND_DOC = "Describe what this command does.";

const controllers = new WeakMap<Buffer, DiagramController>();

export function diagramController(editor: Editor, buffer: Buffer): DiagramController {
  const existing = controllers.get(buffer);
  if (existing) return existing;
  const controller = outlivingItsView(() => new DiagramController(editor, buffer));
  controllers.set(buffer, controller);
  return controller;
}

function outlivingItsView(create: () => DiagramController): DiagramController {
  let created: DiagramController | undefined;
  $effect.root(() => {
    created = create();
  });
  return created!;
}

export function openDiagram(editor: Editor, buffer: Buffer): boolean {
  if (!textContentOf(buffer) || !showAsDiagram(buffer)) return false;
  selectWhatHoldsTheCursor(editor, buffer);
  return true;
}

export function selectWhatHoldsTheCursor(editor: Editor, buffer: Buffer): void {
  diagramController(editor, buffer).selectWhatHoldsTheCursor();
}

export class DiagramController {
  selected = $state<string | undefined>(undefined);
  opened = $state<Record<string, boolean>>({});
  folded = $state<Record<string, boolean>>({});
  private definitionsVersion = $state(0);

  private readonly ofThisFile: FunctionDescription[] = $derived.by(() => {
    void this.content.version;
    return definitionsOf(readWhatReads(this.content.text()), () => []).map(describeDefinition);
  });

  readonly projection: Projection = $derived.by(() => {
    void this.definitionsVersion;
    void this.content.version;
    return projectSource(this.content.text(), (name) => this.describeUnlessOfThisFile(name));
  });

  constructor(
    readonly editor: Editor,
    readonly buffer: Buffer,
  ) {}

  get style(): DiagramStyle {
    return styleIn(this.editor);
  }

  get content(): TextBuffer {
    return textContentOf(this.buffer)!;
  }

  refresh(): void {
    this.definitionsVersion += 1;
  }

  get steps(): Step[] {
    return stepsShownIn(this.style, this.projection.diagram, this.opened, this.folded);
  }

  get selection(): Selection | undefined {
    return this.selectable.find((each) => spanKey(spanOfSelection(each)) === this.selected);
  }

  get selectedStep(): Step | undefined {
    return this.selection?.kind === "step" ? this.selection.step : undefined;
  }

  private get selectable(): Selection[] {
    const { definitions, items } = this.projection.diagram;
    return [
      ...this.steps.map((step): Selection => ({ kind: "step", step })),
      ...definitions.map((definition): Selection => ({ kind: "definition", definition })),
      ...items.flatMap((item): Selection[] =>
        item.type === "unreadable" ? [{ kind: "unreadable", part: item.part }] : [],
      ),
    ];
  }

  isSelected(span: Span): boolean {
    return this.selected === spanKey(span);
  }

  select(span: Span | undefined): void {
    this.selected = span && spanKey(span);
  }

  toggleSelected(span: Span): void {
    this.select(this.isSelected(span) ? undefined : span);
  }

  selectNext(delta: 1 | -1): void {
    const { steps } = this;
    const from = this.selection && spanOfSelection(this.selection).start;
    const next =
      delta === 1
        ? steps.find(({ start }) => from === undefined || start > from)
        : steps.findLast(({ start }) => from === undefined || start < from);
    if (next) this.select(next);
  }

  selectWhatHoldsTheCursor(): void {
    const position = this.startOfTheWordsAtTheCursor();
    const around = this.selectable.filter((each) => {
      const { start, end } = spanOfSelection(each);
      return start <= position && position <= end;
    });
    const [innermost] = around.map(spanOfSelection).sort((a, b) => lengthOf(a) - lengthOf(b));
    this.select(innermost);
  }

  private startOfTheWordsAtTheCursor(): number {
    const { point, state } = this.content;
    const line = state.doc.lineAt(point);
    return Math.max(point, line.from + line.text.search(/\S|$/));
  }

  showText(): void {
    if (this.selection) this.content.moveTo(spanOfSelection(this.selection).start);
    showAsText(this.buffer);
  }

  showTextOf(part: UnreadableText): void {
    this.content.moveTo(part.position);
    showAsText(this.buffer);
  }

  toggleOpen(slot: Slot): void {
    const key = spanKey(slot);
    this.opened = { ...this.opened, [key]: !this.opened[key] };
  }

  toggleFold(key: string): void {
    this.folded = { ...this.folded, [key]: !this.folded[key] };
  }

  closeBrackets(part: UnreadableText): void {
    if (part.closed !== undefined) this.replace(part, part.closed);
  }

  async editUnreadable(part: UnreadableText): Promise<void> {
    const text = await this.ask("Text: ", part.text);
    readSource(text);
    this.replace(part, text);
  }

  deletePart(part: Step | Definition | UnreadableText): void {
    const wasSelected = this.isSelected(part);
    this.apply("place" in part ? this.deletionOf(part) : [removal(this.tree, part)]);
    if (wasSelected) this.select(undefined);
  }

  private deletionOf(step: Step): TextPatch[] {
    return this.bodyHolding(step) ? deleteStep(this.tree, step) : [emptied(step)];
  }

  addStepToTheSelection(): Promise<void> {
    switch (this.selection?.kind) {
      case "step":
        return this.addStepBelow(this.selection.step);
      case "definition":
        return this.addStepTo(this.selection.definition);
      default:
        throw userError("Select a command or a step first");
    }
  }

  addStepTo({ body }: Definition): Promise<void> {
    return this.addStepAt(body, body.steps.length);
  }

  canAddBelow(step: Step): boolean {
    const body = this.bodyHolding(step);
    return body !== undefined && canAddTo(body);
  }

  addStepBelow(step: Step): Promise<void> {
    const body = this.bodyHolding(step);
    if (!body || !canAddTo(body)) throw userError("No step fits below this one");
    return this.addStepAt(body, step.place.index - body.first + 1);
  }

  async addStepAt(body: Body, index: number): Promise<void> {
    const formText = await this.askOverUnchangedText(() => this.readNewStep("Add step: "));
    this.insert(insertStep(this.tree, body, index, formText));
  }

  async addLine(): Promise<void> {
    const formText = await this.askOverUnchangedText(() => this.readNewStep("Add line: "));
    this.addAtTheEnd(formText);
  }

  async editStep(step: Step): Promise<void> {
    this.replace(step, oneForm(await this.ask("Step: ", step.text)));
  }

  async editSlot(slot: Slot): Promise<void> {
    const text = await this.askOverUnchangedText(() => this.readSlot(slot));
    this.apply(replaceSlot(this.tree, slot, oneForm(text)));
  }

  canMove(step: Step, direction: -1 | 1): boolean {
    if (!canMove(step, direction)) return false;
    const other = step.place.elements[step.place.index + direction]!;
    const [from, to] = direction === -1 ? [other.end, step.start] : [step.end, other.start];
    return !this.tree.unreadable.some((part) => from <= part.start && part.end <= to);
  }

  moveStep(step: Step, direction: -1 | 1): void {
    if (!this.canMove(step, direction)) return;
    const movedTo = movedStepStart(this.tree, step, direction);
    const other = step.place.elements[step.place.index + direction]!;
    const [first, second] = direction === -1 ? [other, step] : [step, other];
    const { folded, opened } = this;
    this.apply(moveStep(this.tree, step, direction));
    this.folded = carryMovedKeys(folded, first, second);
    this.opened = carryMovedKeys(opened, first, second);
    this.selectWhatStartsAt(movedTo);
  }

  wrapInWhen(step: Step): void {
    this.apply(wrapInWhen(this.tree, step));
    this.selectWhatStartsAt(step.start);
  }

  async newCommand(): Promise<void> {
    const name = oneName(await this.ask("New command: "), "A command name is one word");
    this.addAtTheEnd(newCommandText(name, NEW_COMMAND_DOC));
  }

  async rename(definition: Definition): Promise<void> {
    const before = definition.name.text;
    const name = oneName(await this.ask("Rename to: ", before), "A name is one word");
    this.apply(renameDefinition(this.tree, definition, name));
    const lines = linesNaming(this.tree, before);
    if (name !== before && lines.length > 0)
      this.editor.message(`${before} still stands on line ${lines.join(", ")}`);
  }

  async editLabel(definition: Definition): Promise<void> {
    const label = await this.askWords("Label: ", definition.label?.text);
    this.apply(setOption(this.tree, definition, "label", label));
  }

  async editDoc(definition: Definition): Promise<void> {
    const doc = await this.askWords("Doc: ", definition.doc?.text);
    this.apply(setDoc(this.tree, definition, doc));
  }

  async addParameter(definition: Definition): Promise<void> {
    const parameter = await this.askOverUnchangedText(() => this.readParameterOf(definition));
    this.apply(addParameter(this.tree, definition, parameter));
  }

  removeParameter(definition: Definition, parameter: DefinitionParameter): void {
    this.apply(removeParameter(this.tree, definition, parameter));
  }

  private addAtTheEnd(formText: string): void {
    this.insert(addDefinition(this.tree, formText));
  }

  private brokenPartTakingIn(patches: TextPatch[]): UnreadablePart | undefined {
    if (patches.every(({ insert }) => insert.trim() === "")) return undefined;
    const firstChange = Math.min(...patches.map(({ from }) => from));
    const after = readWhatReads(applyPatches(this.content.text(), patches)).unreadable;
    return this.tree.unreadable
      .filter(({ end }) => end <= firstChange)
      .find(({ start, end }) => !after.some((part) => part.start === start && part.end === end));
  }

  private repairFirst(part: UnreadablePart): LispError {
    const line = lineNumberAt(this.tree.source, part.position);
    return userError(`Repair line ${line} first: ${part.message}`);
  }

  private async askWords(prompt: string, words = ""): Promise<string> {
    if (isOneLineOfText(words)) return this.ask(prompt, words);
    return readFromOneLine(await this.ask(prompt, writtenOnOneLine(words)));
  }

  private async ask(prompt: string, initial = ""): Promise<string> {
    if (!isOneLineOfText(initial))
      throw userError("This has more than one line, change it in the text");
    return this.askOverUnchangedText(() => this.editor.minibuffer.read({ prompt, initial }));
  }

  private async askOverUnchangedText<T>(ask: () => Promise<T>): Promise<T> {
    const before = this.content.text();
    const answer = await ask();
    if (this.content.text() !== before) throw userError("The buffer changed, try again");
    return answer;
  }

  private async readSlot({ parameter, node, label, text }: Slot): Promise<string> {
    if (!parameter) return this.ask(`${label || "Value"}: `, text);
    if (!isValueOfKind(node, parameter.kind)) return this.ask(promptOf(parameter), text);
    if (parameter.kind === "string" && node.kind === "string")
      return slotTextFor(await this.askWords(promptOf(parameter), node.value), parameter.kind);
    return slotTextFor(await this.editor.readParameter(parameter), parameter.kind);
  }

  private async readParameterOf(definition: Definition): Promise<NewParameter> {
    const { minibuffer } = this.editor;
    const answer = await minibuffer.read({ prompt: "Parameter name: " });
    const name = oneName(answer, "A parameter name is one word");
    if (definition.head !== "defcommand") return { name, kind: "expression" };
    const kind = (await minibuffer.read({
      prompt: "Kind: ",
      requireMatch: true,
      completion: (input) =>
        PARAMETER_KINDS.filter((each) => each.startsWith(input.trim())).map((value) => ({
          value,
        })),
    })) as ParameterKind;
    const usual = promptOf({ name, kind });
    const prompt = await minibuffer.read({ prompt: "Prompt: ", initial: usual });
    if (kind === "choice")
      return { name, kind, prompt: prompt || usual, choices: await this.readChoices() };
    return { name, kind, ...(prompt ? { prompt } : {}) };
  }

  private async readChoices(): Promise<string[]> {
    const answer = await this.editor.minibuffer.read({ prompt: "Choices, split by commas: " });
    const choices = answer.split(",").flatMap((each) => each.trim() || []);
    if (choices.length === 0) throw userError("Write at least one choice");
    return choices;
  }

  private async readNewStep(prompt: string): Promise<string> {
    const described = this.editor.lisp.describeFunctions();
    const name = await this.editor.minibuffer.read({
      prompt,
      requireMatch: true,
      completion: (input) => paletteCandidates(described, input, this.ofThisFile),
    });
    const slots: string[] = [];
    for (const parameter of requiredParameters(this.describe(name)!)) {
      const value = await this.editor.readParameter(parameter);
      slots.push(oneForm(slotTextFor(value, parameter.kind)));
    }
    return `(${[name, ...slots].join(" ")})`;
  }

  private describe(name: string): FunctionDescription | undefined {
    return this.descriptionInThisFile(name) ?? this.editor.lisp.describeFunction(name);
  }

  private describeUnlessOfThisFile(name: string): FunctionDescription | undefined {
    return this.descriptionInThisFile(name) ? undefined : this.editor.lisp.describeFunction(name);
  }

  private descriptionInThisFile(name: string): FunctionDescription | undefined {
    return this.ofThisFile.findLast((each) => each.name === name);
  }

  private get tree(): PartialTree {
    return this.projection.tree;
  }

  private bodyHolding(step: Step): Body | undefined {
    const { elements, first, index, end } = step.place;
    if (elements === this.tree.forms)
      return { container: undefined, elements, first: index, end, steps: [step] };
    return bodiesOf(this.projection.diagram).find(
      (body) => body.elements === elements && body.first === first,
    );
  }

  private replace(span: Span, text: string): void {
    this.apply([{ from: span.start, to: span.end, insert: text }]);
    this.selectWhatStartsAt(span.start);
  }

  private insert(patches: TextPatch[]): void {
    this.apply(patches);
    const start = startOfTheInserted(patches);
    this.unfoldAround(start);
    this.selectWhatStartsAt(start);
  }

  private apply(edits: TextPatch[]): void {
    const { editor, buffer, content } = this;
    requireWritable({ editor, buffer, text: content });
    if (edits.length === 0) return;
    const patches = edits.map((edit) => keepingWordsApart(content.text(), edit));
    const broken = this.brokenPartTakingIn(patches);
    if (broken) throw this.repairFirst(broken);
    content.dispatch({ changes: patches, annotations: isolateHistory.of("full") });
    this.folded = carryKeys(this.folded, patches);
    this.opened = carryKeys(this.opened, patches);
    this.selected = this.selected && carryKey(this.selected, patches);
  }

  private unfoldAround(position: number): void {
    this.folded = Object.fromEntries(
      Object.entries(this.folded).filter(([key]) => {
        const [start, end] = key.split(/[-:]/).map(Number) as [number, number];
        return position < start || end < position;
      }),
    );
  }

  private selectWhatStartsAt(position: number): void {
    const wordsAt = position + this.content.text().slice(position).search(/\S|$/);
    this.select(this.selectable.map(spanOfSelection).find(({ start }) => start === wordsAt));
  }
}

function spanOfSelection(selection: Selection): Span {
  switch (selection.kind) {
    case "step":
      return selection.step;
    case "definition":
      return selection.definition;
    case "unreadable":
      return selection.part;
  }
}

function startOfTheInserted(patches: TextPatch[]): number {
  const [{ from, insert }] = patches as [TextPatch];
  return from + insert.indexOf("(");
}

function lengthOf({ start, end }: Span): number {
  return end - start;
}

function isValueOfKind(node: SyntaxNode, kind: ParameterKind): boolean {
  switch (node.kind) {
    case "string":
      return textKind(kind);
    case "number":
      return kind === "number";
    case "symbol":
      return node.name === "nil" ? kind !== "expression" : node.name === "t" && kind === "boolean";
    case "prefix":
      return SYMBOL_KINDS.has(kind) && /^(quote|function)$/.test(node.prefix);
    default:
      return false;
  }
}

function oneForm(text: string): string {
  const [form, ...others] = readSource(text).forms;
  if (!form || others.length > 0) throw userError("Write one expression");
  return text.slice(form.start, form.end);
}
