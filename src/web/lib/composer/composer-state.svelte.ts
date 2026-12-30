import { commandCandidate } from "../../../shared/command-candidate";
import type {
  Candidate,
  CandidateKind,
  CompletionRequest,
  CompletionResult,
} from "../../../shared/completion";
import type { HistoryEntry } from "../../../shared/protocol";
import {
  applyCandidate,
  isPlainLiteral,
  parseLine,
  quoteWord,
  unquoteWord,
  type LineEdit,
} from "../../../shared/shell";
import type { PanelBody } from "../swipe/panel-body";
import { canBeSwiped } from "../swipe/swipe-match";
import {
  distinctCandidates,
  groupCandidates,
  inGroupOrder,
  kindOrder,
  type CandidateGroup,
} from "./candidate-groups";
import { caretIndex, chipsOf, indexOfChipBeingBuilt, KindMemory, wordPathAt } from "./chips";
import { HistoryPalette } from "./history-palette.svelte";
import { distinctLines, HistoryWalk } from "./history-walk";
import { otherMode, type InputMode } from "./input-mode";
import { defaultTiming, LatestRequest, type RequestTiming } from "./latest-request.svelte";
import {
  appendPickedWord,
  clampCursor,
  emptyEdit,
  gapAfterWordAtCursor,
  insertAfterWordAtCursor,
  insertAtCursorApart,
  insertLiteralWord,
  insertOperator,
  insertWordAtCursor,
  lineAtEnd,
  withoutBreaksBetweenWords,
  withoutTrailingGap,
  removeTokenBeforeCursor,
  replaceTokenKeepingCursor,
  replaceWordAtCursor,
  withGapAtCursor,
  wordAtCursor,
} from "./line-edits";
import { offerFor, type Offer, type ReplaceRange } from "./offer";
import { swapsFor } from "./operators";
import { startTab, TabCycle, type TabDirection } from "./tab-cycle";

export interface ComposerServices {
  complete(request: CompletionRequest): Promise<CompletionResult>;
  searchHistory(query: string, limit: number): Promise<HistoryEntry[]>;
  onRun(line: string): void;
  onSave(line: string): void;
  onForget(line: string): void;
}

export interface ComposerOptions {
  line?: string;
  mode?: InputMode;
  timing?: RequestTiming;
  panelBody?: PanelBody;
}

export type RunOutcome = "ran" | "held" | "refused";
export type SwipeOutcome = "added" | "nothing fits" | "line moved on";

export interface Swiped {
  before: LineEdit;
  range: ReplaceRange;
  added: Candidate;
  others: Candidate[];
}

export const recentLimit = 6;
export const historyWalkLimit = 200;
export const otherWordsAfterASwipe = 6;

type CommitSource = "edit" | "move" | "tab" | "history" | "run" | "swipe";
type PickBestFirst = (words: readonly Candidate[]) => Candidate[];

interface WaitingSwipe {
  dropped: boolean;
  outcome: Promise<SwipeOutcome>;
}

interface CommitOptions {
  immediate?: boolean;
  source?: CommitSource;
}

export class ComposerState {
  line = $state("");
  cursor = $state(0);
  mode = $state<InputMode>("tap");
  #disabled = $state(false);
  runHeld = $state(false);
  menuDismissed = $state(false);
  literalOpen = $state(false);
  folded = $state(false);
  selectedChipStart = $state<number | null>(null);
  expanded = $state.raw<ReadonlySet<CandidateKind>>(new Set());
  showingAll = $state.raw<ReadonlySet<CandidateKind>>(new Set());
  recent = $state.raw<string[]>([]);
  savedLines = $state.raw<string[]>([]);
  commandNames = $state.raw<readonly string[]>([]);
  tabCycle = $state.raw<TabCycle | null>(null);
  tabIndex = $state(-1);
  panelBody = $state<PanelBody>("list");
  swipePreview = $state.raw<Candidate | null>(null);
  swiped = $state.raw<Swiped | null>(null);

  readonly completions: LatestRequest<CompletionRequest, CompletionResult>;
  readonly alternatives: LatestRequest<CompletionRequest, CompletionResult>;
  readonly history: HistoryPalette;
  readonly #kinds = new KindMemory();

  readonly parsed = $derived(parseLine(this.line));
  readonly chips = $derived(this.parsed.structured ? chipsOf(this.parsed, this.#kinds) : null);
  readonly caret = $derived(this.chips === null ? 0 : caretIndex(this.chips, this.cursor));
  readonly chipBeingBuilt = $derived(
    this.chips === null ? -1 : indexOfChipBeingBuilt(this.chips, this.cursor),
  );
  readonly wordBeingBuilt = $derived(wordAtCursor(this.#edit).raw);
  readonly filterText = $derived(filterTextOf(this.wordBeingBuilt));
  readonly offer: Offer | null = $derived(this.#currentOffer());
  readonly groups: CandidateGroup[] = $derived(
    groupCandidates(this.offer?.candidates ?? [], {
      expanded: this.expanded,
      showingAll: this.showingAll,
      typed: this.offer?.typed ?? "",
    }),
  );
  readonly cutShort = $derived(this.#offerCutShort());
  readonly pickable: Candidate[] = $derived(this.#suggestionsToSlideThrough());
  readonly everyPickable: Candidate[] = $derived(this.#everythingToSlideThrough());
  readonly everyPickableCutShort = $derived(this.cutShort && !this.#everyCommandIsKnown());
  readonly swipeable: Candidate[] = $derived(this.#everythingToSwipe());
  readonly menu: readonly Candidate[] = $derived(
    this.tabCycle?.candidates ?? inGroupOrder(this.offer?.candidates ?? []),
  );
  readonly menuOpen = $derived(
    this.mode === "type" && !this.menuDismissed && this.line !== "" && this.#menuIsUseful(),
  );
  readonly selectedChip = $derived(
    this.chips?.find((chip) => chip.token.start === this.selectedChipStart) ?? null,
  );
  readonly alternativeCandidates: Candidate[] | null = $derived(this.#alternativesForChip());
  readonly alternativeGroups: CandidateGroup[] = $derived(
    groupCandidates(this.alternativeCandidates ?? [], {
      expanded: this.expanded,
      showingAll: this.showingAll,
      typed: this.selectedChip?.token.text ?? "",
    }),
  );
  readonly alternativeOperators: string[] = $derived(
    this.selectedChip === null
      ? []
      : swapsFor(this.selectedChip.role, this.selectedChip.token.text),
  );
  readonly literalInitial = $derived(unquoteWord(this.wordBeingBuilt));
  readonly canRun = $derived(!this.disabled && this.line.trim() !== "");
  readonly looksUnfinished = $derived(this.parsed.unfinished);

  readonly #services: ComposerServices;
  #alternativesQuery = $state.raw<CompletionRequest | null>(null);
  #walk: Promise<HistoryWalk | null> | null = null;
  #recentTicket = 0;
  #session: string | undefined;
  #folder = "";
  #settleOpenEdit: (() => void) | null = null;
  #waitingSwipes: WaitingSwipe[] = [];
  readonly #drafts = new Map<string, LineEdit>();

  constructor(services: ComposerServices, options: ComposerOptions = {}) {
    const timing = options.timing ?? defaultTiming;
    this.#services = services;
    this.completions = new LatestRequest((request) => services.complete(request), timing);
    this.alternatives = new LatestRequest((request) => services.complete(request), timing);
    this.history = new HistoryPalette(
      (query, limit) => services.searchHistory(query, limit),
      timing,
    );
    this.mode = options.mode ?? "tap";
    this.panelBody = options.panelBody ?? "list";
    this.line = options.line ?? "";
    this.cursor = this.line.length;
    this.#refresh(true);
    void this.#loadRecent();
  }

  get disabled(): boolean {
    return this.#disabled;
  }

  set disabled(disabled: boolean) {
    const enabled = this.#disabled && !disabled;
    this.#disabled = disabled;
    if (enabled) this.#askAgain();
  }

  get session(): string | undefined {
    return this.#session;
  }

  set session(session: string | undefined) {
    if (session === undefined || session === this.#session) return;
    const left = this.#session;
    this.#session = session;
    if (left === undefined) return;
    this.#drafts.set(left, this.#edit);
    this.#switchTo(this.#drafts.get(session) ?? emptyEdit);
  }

  movedTo(session: string | undefined, folder: string): void {
    const anotherSession = session !== undefined && session !== this.#session;
    const anotherFolder = folder !== "" && this.#folder !== "" && folder !== this.#folder;
    this.#folder = folder;
    if (anotherSession) this.session = session;
    else if (anotherFolder) this.#askInTheNewFolder();
  }

  get #edit(): LineEdit {
    return { line: this.line, cursor: this.cursor };
  }

  adoptLine(line: string): void {
    if (line !== this.line) this.#commit(lineAtEnd(line), { immediate: true });
  }

  replaceLine(line: string): void {
    this.#replaceWhole(lineAtEnd(line));
  }

  typed(line: string, cursor: number): void {
    this.menuDismissed = false;
    this.#commit({ line, cursor });
  }

  moveCursor(cursor: number): void {
    if (cursor !== this.cursor) this.#commit({ line: this.line, cursor }, { source: "move" });
  }

  moveCursorToEnd(): void {
    this.#commit(this.#tapGap(lineAtEnd(this.line)), { immediate: true });
  }

  typeWord(raw: string): void {
    const onlySpacesOnAnEmptyWord = raw.trim() === "" && this.wordBeingBuilt === "";
    if (onlySpacesOnAnEmptyWord) return;
    this.#commit(replaceWordAtCursor(this.#edit, raw), { immediate: /\s$/.test(raw) });
  }

  typeInFilter(text: string): void {
    const word = this.wordBeingBuilt;
    if (word === "" && text.trim() !== "") this.#commit(insertAtCursorApart(this.#edit, text));
    else if (!hasSeveralRows(word)) this.typeWord(rawWordFromFilter(text, word));
    else if (parseLine(word).unfinished) this.typeWord(withLastRow(word, text));
    else this.#commit(insertAfterWordAtCursor(this.#edit, text));
  }

  acceptWordBeingBuilt(): void {
    const first = this.groups.flatMap((group) => group.shown)[0];
    if (first !== undefined) this.choose(first);
    else if (this.wordBeingBuilt !== "") this.typeWord(this.wordBeingBuilt + " ");
  }

  choose(candidate: Candidate): void {
    if (this.offer !== null) this.#putWord(this.line, this.offer.range, candidate);
  }

  pick(candidate: Candidate): void {
    this.folded = false;
    this.choose(candidate);
  }

  lineAround(candidate: Candidate): { before: string; word: string; after: string } {
    const range = this.offer?.range ?? {
      replaceStart: this.line.length,
      replaceEnd: this.line.length,
    };
    const before = this.line.slice(0, range.replaceStart);
    const picked = applyCandidate(this.line, range, candidate).line;
    const after = picked.slice(before.length + candidate.insertText.length);
    return { before, word: candidate.insertText, after };
  }

  showInThePanel(body: PanelBody): void {
    this.panelBody = body;
    this.#forgetTheSwipe();
  }

  typeOnKeys(text: string): void {
    const word = this.wordBeingBuilt;
    if (text === " " && isShownUnquoted(word)) this.typeWord(word + text);
    else this.typeInFilter(this.filterText + text);
  }

  eraseOnKeys(): void {
    const waiting = this.#waitingSwipes.pop();
    if (waiting !== undefined) waiting.dropped = true;
    else if (this.swiped !== null) this.#commit(this.swiped.before, { immediate: true });
    else if (this.filterText !== "") this.#eraseLastCharacter();
    else this.removeLastWord();
  }

  #eraseLastCharacter(): void {
    const word = this.wordBeingBuilt;
    const cut = [...this.filterText].slice(0, -1).join("");
    if (hasSeveralRows(word)) this.typeWord(withLastRow(word, cut));
    else this.typeWord(cut !== "" && isShownUnquoted(word) ? quoteWord(cut) : cut);
  }

  addSwiped(bestFirst: PickBestFirst): Promise<SwipeOutcome> {
    const earlier = this.#waitingSwipes.at(-1);
    const swipe: WaitingSwipe = { dropped: false, outcome: Promise.resolve("line moved on") };
    this.#waitingSwipes.push(swipe);
    swipe.outcome = this.#addInTurn(swipe, earlier, bestFirst).finally(() => {
      this.#waitingSwipes = this.#waitingSwipes.filter((each) => each !== swipe);
    });
    return swipe.outcome;
  }

  async #addInTurn(
    swipe: WaitingSwipe,
    earlier: WaitingSwipe | undefined,
    bestFirst: PickBestFirst,
  ): Promise<SwipeOutcome> {
    const earlierOutcome = earlier === undefined ? "added" : await earlier.outcome;
    if (swipe.dropped) return "line moved on";
    if (earlierOutcome !== "added") return earlierOutcome;
    const offer = await this.#exactOffer();
    if (offer === null || swipe.dropped) return "line moved on";
    const [added, ...others] = bestFirst(this.swipeable);
    if (added === undefined) return "nothing fits";
    const before = this.#edit;
    this.#putWord(before.line, offer.range, added, "swipe");
    const shownOthers = others.slice(0, otherWordsAfterASwipe);
    this.swiped = { before, range: offer.range, added, others: shownOthers };
    return "added";
  }

  takeInstead(candidate: Candidate): void {
    const swiped = this.swiped;
    if (swiped === null) return;
    const { before, range, added } = swiped;
    this.#putWord(before.line, range, candidate);
    const others = swiped.others.map((other) => (other === candidate ? added : other));
    this.swiped = { before, range, added: candidate, others };
  }

  toggleGroup(kind: CandidateKind): void {
    this.expanded = toggled(this.expanded, kind);
  }

  showAllOf(kind: CandidateKind): void {
    this.showingAll = new Set([...this.showingAll, kind]);
  }

  addOperator(operator: string): void {
    this.#settleOpenEdit?.();
    this.#commit(insertOperator(this.#edit, operator), { immediate: true });
  }

  removeLastWord(): void {
    this.#commit(this.#tapGap(removeTokenBeforeCursor(this.#edit)), { immediate: true });
  }

  clear(): void {
    this.#replaceWhole(emptyEdit);
  }

  openLiteral(): void {
    if (hasLineBreak(this.literalInitial)) {
      this.#commit(gapAfterWordAtCursor(this.#edit), { immediate: true });
    }
    this.literalOpen = true;
  }

  closeLiteral(): void {
    this.literalOpen = false;
  }

  addLiteralWord(text: string): void {
    this.literalOpen = false;
    this.#commit(insertLiteralWord(this.#edit, text), { immediate: true });
  }

  whileEditing(settle: () => void): () => void {
    this.#settleOpenEdit = settle;
    return () => {
      if (this.#settleOpenEdit === settle) this.#settleOpenEdit = null;
    };
  }

  addWord(raw: string): boolean {
    this.#settleOpenEdit?.();
    return this.#commitWhenPossible(insertWordAtCursor(this.#edit, raw));
  }

  addPickedWord(text: string): boolean {
    this.#settleOpenEdit?.();
    const line = appendPickedWord(this.line, text);
    return this.#commitWhenPossible(line === undefined ? undefined : lineAtEnd(line));
  }

  selectChip(start: number): void {
    if (this.selectedChipStart === start) {
      this.deselectChip();
      return;
    }
    const place = this.literalOpen ? this.#placeWithTheTextAdded(start) : start;
    const chip = this.chips?.find((each) => each.token.start === place);
    if (chip === undefined) return;
    this.selectedChipStart = place;
    this.showingAll = new Set();
    const query = { line: this.line.slice(0, place), cursor: place };
    this.#alternativesQuery = query;
    if (swapsFor(chip.role, chip.token.text).length > 0) this.alternatives.cancel();
    else void this.alternatives.ask(query, { now: true });
  }

  #placeWithTheTextAdded(place: number): number {
    const isBehind = place >= this.cursor;
    const fromTheEnd = this.line.length - place;
    this.#settleOpenEdit?.();
    return isBehind ? this.line.length - fromTheEnd : place;
  }

  retryAlternatives(): void {
    if (this.#alternativesQuery !== null) {
      void this.alternatives.ask(this.#alternativesQuery, { now: true });
    }
  }

  deselectChip(): void {
    this.selectedChipStart = null;
    this.#alternativesQuery = null;
    this.alternatives.cancel();
  }

  swapSelectedChip(insertText: string, kind?: CandidateKind): void {
    const chip = this.selectedChip;
    if (chip === null) return;
    const edit = replaceTokenKeepingCursor(this.#edit, chip.token, insertText);
    if (kind !== undefined) this.#rememberKind(edit.line, chip.token.start, kind);
    this.#commit(edit, { immediate: true });
  }

  editSelectedChip(raw: string): void {
    if (raw === this.selectedChip?.token.text) {
      this.deselectChip();
      return;
    }
    const words = withoutBreaksBetweenWords(raw).replace(/^[ \t]+/, "");
    this.swapSelectedChip(withoutTrailingGap(words));
  }

  deleteSelectedChip(): void {
    this.swapSelectedChip("");
  }

  insertAfterSelectedChip(): void {
    const chip = this.selectedChip;
    if (chip === null) return;
    this.#commit(withGapAtCursor({ line: this.line, cursor: chip.token.end }), {
      immediate: true,
    });
  }

  setMode(mode: InputMode): void {
    this.mode = mode;
    this.#walk = null;
    this.folded = false;
    this.menuDismissed = false;
    this.literalOpen = false;
    this.#endTabCycle();
    this.deselectChip();
  }

  toggleMode(): void {
    this.setMode(otherMode(this.mode));
  }

  async tab(direction: TabDirection = 1): Promise<void> {
    this.menuDismissed = false;
    if (this.tabCycle !== null) {
      this.#stepTabCycle(direction);
      return;
    }
    const asked = this.#edit;
    const offer = await this.#exactOffer();
    if (offer === null || this.line !== asked.line || this.cursor !== asked.cursor) return;
    const start = startTab(asked, offer);
    if (start.kind === "edit") this.#commit(start.edit, { immediate: true });
    if (start.kind === "cycle") {
      this.tabCycle = start.cycle;
      this.#stepTabCycle(direction);
    }
  }

  closeMenu(): void {
    this.menuDismissed = true;
    this.#endTabCycle();
  }

  async historyOlder(): Promise<void> {
    const pending = (this.#walk ??= this.#startWalk(this.line));
    const walk = await pending;
    if (walk === null || this.#walk !== pending) return;
    const line = walk.older();
    if (line !== null) this.#commit(lineAtEnd(line), { source: "history" });
  }

  async historyNewer(): Promise<void> {
    const pending = this.#walk;
    if (pending === null) return;
    const walk = await pending;
    if (walk === null || this.#walk !== pending) return;
    const line = walk.newer();
    if (line !== null) this.#commit(lineAtEnd(line), { source: "history" });
  }

  putLine(line: string): void {
    this.#replaceWhole(this.#tapGap(lineAtEnd(line)));
  }

  openHistory(): void {
    this.history.open();
  }

  isSaved(line: string): boolean {
    return this.savedLines.includes(line);
  }

  toggleSaved(line: string): void {
    if (this.isSaved(line)) this.#services.onForget(line);
    else this.#services.onSave(line);
  }

  pickFromHistory(line: string): void {
    this.history.close();
    this.putLine(line);
  }

  run(): RunOutcome {
    if (!this.canRun) return "refused";
    const shown = this.line;
    this.#settleOpenEdit?.();
    const addedUnseen = this.folded && this.line !== shown;
    if ((this.looksUnfinished || addedUnseen) && !this.runHeld) {
      this.runHeld = true;
      return "held";
    }
    this.#runLine(withoutTrailingGap(this.line));
    this.#commit(emptyEdit, { immediate: true, source: "run" });
    return "ran";
  }

  runAtOnce(line: string): RunOutcome {
    if (this.disabled || line.trim() === "") return "refused";
    this.#runLine(line);
    return "ran";
  }

  retry(): void {
    this.#refresh(true);
  }

  reloadRecent(): void {
    void this.#loadRecent();
  }

  dispose(): void {
    this.completions.cancel();
    this.alternatives.cancel();
    this.history.close();
  }

  #commit(edit: LineEdit, { immediate = false, source = "edit" }: CommitOptions = {}): void {
    if (source !== "swipe") this.#dropWaitingSwipes();
    this.#forgetTheSwipe();
    const next = clampCursor(edit);
    const emptied = next.line === "" && this.line !== "";
    this.line = next.line;
    this.cursor = next.cursor;
    this.runHeld = false;
    this.deselectChip();
    if (source !== "tab") this.#endTabCycle();
    if (source !== "history" && source !== "move") this.#walk = null;
    if (source === "history") this.menuDismissed = true;
    if (source !== "tab") this.#refresh(immediate);
    if (emptied && source !== "run") void this.#loadRecent();
  }

  #putWord(
    line: string,
    range: ReplaceRange,
    candidate: Candidate,
    source: CommitSource = "edit",
  ): void {
    const edit = applyCandidate(line, range, candidate);
    this.#rememberKind(edit.line, range.replaceStart, candidate.kind);
    this.expanded = new Set();
    this.showingAll = new Set();
    this.#commit(edit, { immediate: true, source });
  }

  #dropWaitingSwipes(): void {
    for (const swipe of this.#waitingSwipes) swipe.dropped = true;
    this.#waitingSwipes = [];
  }

  #forgetTheSwipe(): void {
    this.swiped = null;
    this.swipePreview = null;
  }

  #replaceWhole(edit: LineEdit): void {
    this.closeLiteral();
    this.#commit(edit, { immediate: true });
  }

  #commitWhenPossible(edit: LineEdit | undefined): boolean {
    if (edit === undefined) return false;
    this.#commit(edit, { immediate: true });
    return true;
  }

  #askInTheNewFolder(): void {
    this.#endTabCycle();
    this.#forgetTheSwipe();
    this.completions.forget();
    this.#refresh(true);
    if (this.alternatives.status === "idle") return;
    this.alternatives.forget();
    this.retryAlternatives();
  }

  #askAgain(): void {
    this.#refresh(true);
    if (this.line === "") void this.#loadRecent();
  }

  #switchTo(draft: LineEdit): void {
    this.history.closeAndForget();
    this.completions.forget();
    this.recent = [];
    this.literalOpen = false;
    this.menuDismissed = false;
    this.expanded = new Set();
    this.showingAll = new Set();
    this.#commit(draft, { immediate: true });
    void this.#loadRecent();
  }

  #refresh(immediate: boolean): void {
    void this.completions.ask(this.#edit, { now: immediate });
  }

  async #exactOffer(): Promise<Offer | null> {
    if (this.offer?.exact) return this.offer;
    const answer = await this.completions.ask(this.#edit, { now: true });
    return answer === null ? null : offerFor(answer, this.#edit);
  }

  #stepTabCycle(direction: TabDirection): void {
    const cycle = this.tabCycle;
    if (cycle === null) return;
    const edit = cycle.step(direction);
    this.tabIndex = cycle.index;
    this.#commit(edit, { source: "tab" });
  }

  #endTabCycle(): void {
    this.tabCycle = null;
    this.tabIndex = -1;
  }

  async #startWalk(draft: string): Promise<HistoryWalk | null> {
    try {
      const entries = await this.#services.searchHistory("", historyWalkLimit);
      return new HistoryWalk(distinctLines(entries), draft);
    } catch {
      return null;
    }
  }

  async #loadRecent(): Promise<void> {
    const ticket = ++this.#recentTicket;
    try {
      const entries = await this.#services.searchHistory("", recentLimit);
      if (ticket === this.#recentTicket) this.recent = distinctLines(entries).slice(0, recentLimit);
    } catch {
      return;
    }
  }

  #runLine(line: string): void {
    this.#services.onRun(line);
    this.#recentTicket++;
    this.recent = [line, ...this.recent.filter((each) => each !== line)].slice(0, recentLimit);
  }

  #rememberKind(line: string, start: number, kind: CandidateKind): void {
    const path = wordPathAt(parseLine(line), start);
    if (path !== null) this.#kinds.remember(path, kind);
  }

  #tapGap(edit: LineEdit): LineEdit {
    return this.mode === "tap" ? withGapAtCursor(edit) : edit;
  }

  #currentOffer(): Offer | null {
    return offerFor(this.completions.answer, this.#edit);
  }

  #offerCutShort(): boolean {
    return this.offer?.exact === true && this.completions.answer?.result.truncated === true;
  }

  #suggestionsToSlideThrough(): Candidate[] {
    if (!this.#mayPickByFinger()) return [];
    return groupCandidates(this.offer?.candidates ?? [], {
      expanded: this.expanded,
      showingAll: new Set(kindOrder),
      typed: this.offer?.typed ?? "",
    }).flatMap((group) => group.shown);
  }

  #everythingToSlideThrough(): Candidate[] {
    if (this.pickable.length === 0 || !this.#everyCommandIsKnown()) return this.pickable;
    const typed = unquoteWord(this.offer?.typed ?? "");
    return this.commandNames.filter((name) => name.includes(typed)).map(commandCandidate);
  }

  #everythingToSwipe(): Candidate[] {
    if (!this.#mayPickByFinger()) return [];
    const offered = inGroupOrder(this.offer?.candidates ?? []);
    return distinctCandidates([...offered, ...this.everyPickable]).filter(canBeSwiped);
  }

  #mayPickByFinger(): boolean {
    const showsTheSuggestions = this.selectedChip === null && !this.literalOpen;
    return this.mode === "tap" && !this.disabled && showsTheSuggestions;
  }

  #everyCommandIsKnown(): boolean {
    const offered = this.offer?.candidates ?? [];
    return (
      this.completions.answer?.result.truncated === true &&
      this.commandNames.length > 0 &&
      offered.every((candidate) => candidate.source === "commands")
    );
  }

  #alternativesForChip(): Candidate[] | null {
    const answer = this.alternatives.answer;
    if (answer === null || answer.query !== this.#alternativesQuery) return null;
    return distinctCandidates(answer.result.candidates);
  }

  #menuIsUseful(): boolean {
    const [only, ...others] = this.menu;
    if (only === undefined) return false;
    const alreadyTyped = others.length === 0 && only.insertText === this.offer?.typed;
    return !alreadyTyped;
  }
}

function toggled<T>(set: ReadonlySet<T>, item: T): ReadonlySet<T> {
  const next = new Set(set);
  if (next.has(item)) next.delete(item);
  else next.add(item);
  return next;
}

function filterTextOf(raw: string): string {
  if (!hasSeveralRows(raw)) return isShownUnquoted(raw) ? unquoteWord(raw) : raw;
  return parseLine(raw).unfinished ? raw.slice(startOfLastRow(raw)) : "";
}

function hasSeveralRows(raw: string): boolean {
  return hasLineBreak(raw) && !isShownUnquoted(raw);
}

function withLastRow(raw: string, row: string): string {
  return raw.slice(0, startOfLastRow(raw)) + row;
}

function startOfLastRow(raw: string): number {
  return raw.lastIndexOf("\n") + 1;
}

function rawWordFromFilter(text: string, shownRaw: string): string {
  if (!isShownUnquoted(shownRaw)) return text;
  const word = text.trimEnd();
  const endingSpace = text.slice(word.length);
  return word === "" ? endingSpace : quoteWord(word) + endingSpace;
}

function isShownUnquoted(raw: string): boolean {
  const text = unquoteWord(raw);
  return isPlainLiteral(raw) && text !== raw && !hasLineBreak(text);
}

function hasLineBreak(text: string): boolean {
  return /[\n\r]/.test(text);
}
