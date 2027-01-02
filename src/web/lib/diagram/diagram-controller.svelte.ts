import { isolateHistory } from "@codemirror/commands";
import type { Buffer, Editor } from "../kernel/contract";
import { whereIs } from "../kernel/keymap";
import { formatKeySequence } from "../kernel/keys";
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
import { nameAsWords, shownNameOf } from "../lisp/shown-name";
import { baseName } from "../machine/paths";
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
  renameCommand,
  setDoc,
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
import { descriptionOf, type FileStatus } from "./file-status";
import { firstStepsIn } from "./first-steps-variable.svelte";
import { keyRowLinesOf, namesOnTheKeyRow, putOnTheKeyRow, takeOffTheKeyRow } from "./key-row-lines";
import { showAsDiagram, showAsText } from "./modes";
import { linesNaming, nameFromWords, oneName } from "./names";
import { isOneLineOfText, readFromOneLine, writtenOnOneLine } from "./one-line";
import {
  EITHER_OR,
  NEW_COMMAND,
  ONLY_WHEN,
  paletteCandidates,
  type PlaceOfTheNew,
} from "./palette";
import { applyPatches } from "./patches";
import { projectSource, type Projection } from "./project-source";
import { textKind } from "./projection";
import { stepsShownIn } from "./shown-calls";
import { replaceSlot } from "./slot-edits";
import { slotTextFor } from "./slot-text";
import {
  canMove,
  deleteStep,
  EMPTY_IF,
  EMPTY_WHEN,
  emptied,
  insertStep,
  movedStepStart,
  moveStep,
  wrapInWhen,
} from "./step-edits";
import type { DiagramStyle } from "./style";
import { styleIn } from "./style-variable.svelte";
import { requiredParameters } from "./template";
import { lineNumberAt, removal, removalOfAll } from "./text-layout";
import { canAddTo } from "./tree/tree-rows";
import { bodiesOf, definitionAround, stepsInOrder } from "./walk";
import { keepingWordsApart } from "./words-apart";

export type Selection =
  | { kind: "step"; step: Step }
  | { kind: "definition"; definition: Definition }
  | { kind: "unreadable"; part: UnreadableText };

interface PlaceToAdd {
  prompt: string;
  takes: PlaceOfTheNew;
  put(formText: string): TextPatch[];
}

const ADD_TO_THE_FILE = "Add to the file: ";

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

export function letGoOfTheSelection(editor: Editor, buffer: Buffer): void {
  diagramController(editor, buffer).select(undefined);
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

  private readonly onTheKeyRow: Set<string> = $derived(namesOnTheKeyRow(this.tree));

  constructor(
    readonly editor: Editor,
    readonly buffer: Buffer,
  ) {}

  get fileStatus(): FileStatus | undefined {
    return descriptionOf(this.editor, this.buffer)?.status(this.buffer);
  }

  get example(): { button: string; text: string } | undefined {
    return descriptionOf(this.editor, this.buffer)?.example(this.buffer);
  }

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
    this.apply(this.deletionOf(part));
    if (wasSelected) this.select(undefined);
  }

  private deletionOf(part: Step | Definition | UnreadableText): TextPatch[] {
    if ("place" in part)
      return this.bodyHolding(part) ? deleteStep(this.tree, part) : [emptied(part)];
    const goingWithIt =
      "head" in part && this.canStandOnTheKeyRow(part) ? this.keyRowLinesOnlyOf(part) : [];
    return removalOfAll(this.tree, [part, ...goingWithIt]);
  }

  private keyRowLinesOnlyOf({ name: { text }, start }: Definition): Span[] {
    const isDefinedAgain = this.projection.diagram.definitions.some(
      (other) => other.name.text === text && other.start !== start,
    );
    return isDefinedAgain ? [] : keyRowLinesOf(this.tree, text);
  }

  canStandOnTheKeyRow({ head }: Definition): boolean {
    return head === "defcommand" && this.fileStatus !== undefined;
  }

  isOnTheKeyRow(definition: Definition): boolean {
    return this.canStandOnTheKeyRow(definition) && this.onTheKeyRow.has(definition.name.text);
  }

  keysOf(definition: Definition): string {
    if (!this.canStandOnTheKeyRow(definition)) return "";
    const [shortest] = whereIs([this.editor.globalMap], definition.name.text);
    return shortest === undefined ? "" : formatKeySequence(shortest);
  }

  toggleKeyRow(definition: Definition): void {
    const toggle = this.isOnTheKeyRow(definition) ? takeOffTheKeyRow : putOnTheKeyRow;
    this.apply(toggle(this.tree, definition.name.text));
  }

  startFrom(text: string): void {
    this.apply([{ from: 0, to: this.content.text().length, insert: text }]);
  }

  add(): Promise<void> {
    const { selection } = this;
    switch (selection?.kind) {
      case "step":
        return this.addBelow(selection.step);
      case "definition":
        return this.addStepAt(selection.definition.body, selection.definition.body.steps.length);
      default:
        return this.addAt({
          prompt: ADD_TO_THE_FILE,
          takes: "outside",
          put: (formText) => addDefinition(this.tree, formText),
        });
    }
  }

  private addBelow(step: Step): Promise<void> {
    const body = this.bodyHolding(step);
    if (!body || !canAddTo(body))
      return this.addAt({ prompt: ADD_TO_THE_FILE, takes: "no step fits", put: () => [] });
    return this.addAt({
      prompt: `Add below ${onOneLine(step.title)}: `,
      takes: this.placeAt(step.start),
      put: (formText) => insertStep(this.tree, body, step.place.index - body.first + 1, formText),
    });
  }

  addStepAt(body: Body, index: number): Promise<void> {
    return this.addAt({
      prompt: `Add to ${onOneLine(this.titleOfWhatHolds(body))}: `,
      takes: this.placeAt(body.container!.start),
      put: (formText) => insertStep(this.tree, body, index, formText),
    });
  }

  private placeAt(position: number): PlaceOfTheNew {
    return definitionAround(this.projection.diagram, position) ? "inside" : "outside";
  }

  private titleOfWhatHolds({ container }: Body): string {
    const { start, end } = container!;
    const { diagram } = this.projection;
    const definition = diagram.definitions.find((each) => each.node === container);
    if (definition) return shownNameOf(describeDefinition(definition));
    const calls = (slots: Slot[]) => slots.flatMap(({ call }) => call ?? []);
    return stepsInOrder(diagram, calls).findLast((step) => step.start <= start && end <= step.end)!
      .title;
  }

  private async addAt({ prompt, takes, put }: PlaceToAdd): Promise<void> {
    const patches = await this.askOverUnchangedText(async () => {
      const picked = await this.pickWhatToAdd(prompt, takes);
      const formText = await this.textOfTheNew(picked);
      return () =>
        picked === NEW_COMMAND.value ? addDefinition(this.tree, formText) : put(formText);
    });
    this.insert(patches());
  }

  private pickWhatToAdd(prompt: string, place: PlaceOfTheNew): Promise<string> {
    const things = {
      place,
      described: this.editor.lisp.describeFunctions(),
      ofTheFile: this.ofThisFile,
      firstSteps: firstStepsIn(this.editor),
    };
    return this.editor.minibuffer.read({
      prompt,
      requireMatch: true,
      completion: (input) => paletteCandidates(things, input),
    });
  }

  private async textOfTheNew(picked: string): Promise<string> {
    switch (picked) {
      case NEW_COMMAND.value:
        return this.readNewCommand();
      case ONLY_WHEN.value:
        return EMPTY_WHEN;
      case EITHER_OR.value:
        return EMPTY_IF;
      default:
        return this.readNewStep(picked);
    }
  }

  private async readNewCommand(): Promise<string> {
    const name = nameFromWords(await this.editor.minibuffer.read({ prompt: "Name: " }));
    this.refuseATakenName(name);
    return newCommandText(name);
  }

  private refuseATakenName(name: string): void {
    const inThisFile = this.descriptionInThisFile(name);
    if (inThisFile) throw userError(`This file already has ${shownNameOf(inThisFile)}`);
    const known = this.editor.lisp.describeFunction(name);
    const { path } = this.buffer;
    const isFromThisFile = path !== undefined && known?.definedAt?.origin === baseName(path);
    if (known && !isFromThisFile)
      throw userError(`${shownNameOf(known)} is already a command of the app`);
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

  rename(definition: Definition): Promise<void> {
    return definition.head === "defcommand"
      ? this.renameTheCommand(definition)
      : this.renameInTheFile(definition);
  }

  private async renameTheCommand(definition: Definition): Promise<void> {
    const before = definition.name.text;
    const shownBefore = nameAsWords(before);
    const words = (await this.askWords("Rename to: ", shownBefore)).trim();
    const name = words === shownBefore ? before : nameFromWords(words);
    if (name === before) return;
    this.refuseATakenName(name);
    this.apply(renameCommand(this.tree, definition, name));
    this.sayWhereItStillStands(before);
  }

  private async renameInTheFile(definition: Definition): Promise<void> {
    const before = definition.name.text;
    const name = oneName(await this.ask("Rename to: ", before), "A name is one word");
    this.apply(renameDefinition(this.tree, definition, name));
    if (name !== before) this.sayWhereItStillStands(before);
  }

  private sayWhereItStillStands(name: string): void {
    const lines = linesNaming(this.tree, name);
    if (lines.length > 0) this.editor.message(`${name} still stands on line ${lines.join(", ")}`);
  }

  async editDoc(definition: Definition): Promise<void> {
    const doc = await this.askWords("Description: ", definition.doc?.text);
    this.apply(setDoc(this.tree, definition, doc));
  }

  async addParameter(definition: Definition): Promise<void> {
    const parameter = await this.askOverUnchangedText(() => this.readParameterOf(definition));
    this.apply(addParameter(this.tree, definition, parameter));
  }

  removeParameter(definition: Definition, parameter: DefinitionParameter): void {
    this.apply(removeParameter(this.tree, definition, parameter));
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
    const answer = await minibuffer.read({ prompt: "Ask for: " });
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
    const prompt = await minibuffer.read({ prompt: "Question: ", initial: usual });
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

  private async readNewStep(name: string): Promise<string> {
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

function onOneLine(title: string): string {
  return title.replace(/\s+/g, " ");
}
