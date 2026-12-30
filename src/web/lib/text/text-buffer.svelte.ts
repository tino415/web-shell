import { history, redo, undo } from "@codemirror/commands";
import {
  Compartment,
  EditorSelection,
  EditorState,
  type Extension,
  type SelectionRange,
  type StateCommand,
  type StateEffect,
  type Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { TextContent } from "./contract";
import { lineChanges } from "./line-changes";
import {
  isSameFileText,
  lineSeparatorFor,
  parseFileText,
  printFileText,
  type FileText,
  type LineBreaks,
} from "./line-breaks";
import { searchHighlighting, setHighlightedQuery } from "./search";

export interface TextBufferOptions {
  text?: string;
  savedText?: string;
  point?: number;
  modifiedMs?: number;
}

export type LastAction = { kind: "kill" } | { kind: "yank"; from: number; to: number };

export interface Region {
  from: number;
  to: number;
}

export class TextBuffer implements TextContent {
  version = $state(0);
  modified = $state(false);
  markActive = $state(false);
  modifiedMs: number | undefined;
  lastAction: LastAction | undefined;

  private detachedState: EditorState;
  private view: EditorView | undefined;
  private lineBreaks: LineBreaks;
  private saved: FileText;
  private markPosition: number | undefined;
  private scrollPosition: StateEffect<unknown> | undefined;
  private readonly lineSeparator = new Compartment();
  private readonly undoHistory = new Compartment();
  private readonly language = new Compartment();
  private readonly readOnly = new Compartment();
  private readonly label = new Compartment();
  private readonly viewOnly = new Compartment();
  private readonly modifiedListeners = new Set<(modified: boolean) => void>();

  constructor(options: TextBufferOptions = {}) {
    const text = options.text ?? "";
    const { doc, lineBreaks } = parseFileText(text);
    this.lineBreaks = lineBreaks;
    this.detachedState = EditorState.create({
      doc,
      selection: EditorSelection.cursor(Math.min(options.point ?? 0, doc.length)),
      extensions: [
        this.lineSeparator.of(lineSeparatorFor(lineBreaks)),
        this.undoHistory.of(history()),
        searchHighlighting(),
        this.language.of([]),
        this.readOnly.of([]),
        this.label.of([]),
        this.viewOnly.of([]),
      ],
    });
    this.saved = parseFileText(options.savedText ?? text);
    this.modifiedMs = options.modifiedMs;
    this.modified = !isSameFileText(this.file, this.saved);
  }

  get state(): EditorState {
    return this.view?.state ?? this.detachedState;
  }

  private get file(): FileText {
    return { doc: this.state.doc, lineBreaks: this.lineBreaks };
  }

  get editorView(): EditorView | undefined {
    return this.view;
  }

  get point(): number {
    return this.state.selection.main.head;
  }

  get mark(): number | undefined {
    return this.markPosition;
  }

  get region(): Region | undefined {
    if (this.markPosition === undefined) return undefined;
    return {
      from: Math.min(this.markPosition, this.point),
      to: Math.max(this.markPosition, this.point),
    };
  }

  attach(parent: HTMLElement, viewExtensions: Extension): EditorView {
    this.detach();
    this.scrollPosition ??= EditorView.scrollIntoView(this.point, { y: "center" });
    const view = new EditorView({
      state: this.detachedState,
      parent,
      scrollTo: this.scrollPosition,
      dispatchTransactions: (transactions, target) => {
        target.update(transactions);
        for (const transaction of transactions) this.observe(transaction);
      },
    });
    this.view = view;
    this.rememberScrollPositionOf(view);
    view.dispatch({ effects: this.viewOnly.reconfigure(viewExtensions) });
    return view;
  }

  private rememberScrollPositionOf(view: EditorView): void {
    const box = view.scrollDOM;
    box.addEventListener("scroll", () => {
      if (box.isConnected) this.scrollPosition = view.scrollSnapshot();
    });
  }

  detach(): void {
    this.lastAction = undefined;
    const view = this.view;
    if (!view) return;
    view.dispatch({ effects: this.viewOnly.reconfigure([]) });
    this.detachedState = view.state;
    this.view = undefined;
    view.destroy();
  }

  text(): string {
    return this.state.doc.toString();
  }

  fileText(): string {
    return printFileText(this.file);
  }

  savedText(): string {
    return printFileText(this.saved);
  }

  slice(from: number, to: number): string {
    return this.state.sliceDoc(from, to);
  }

  replace(from: number, to: number, insert: string): void {
    this.dispatch({ changes: { from, to, insert } });
  }

  undo(): void {
    this.runCommand(undo);
  }

  redo(): void {
    this.runCommand(redo);
  }

  runCommand(command: StateCommand): boolean {
    return command({
      state: this.state,
      dispatch: (transaction) => this.apply(transaction),
    });
  }

  dispatch(...specs: TransactionSpec[]): void {
    this.apply(this.state.update(...specs));
  }

  insertAtPoint(text: string): void {
    this.replaceAndMovePast(this.point, this.point, text);
  }

  replaceAndMovePast(from: number, to: number, text: string): void {
    const insert = this.state.toText(text);
    this.dispatch({
      changes: { from, to, insert },
      selection: EditorSelection.cursor(from + insert.length),
      scrollIntoView: true,
    });
  }

  replaceAll(text: string): void {
    const { doc, lineBreaks } = parseFileText(text);
    const forgetsUndo = lineBreaks !== this.lineBreaks;
    this.lineBreaks = lineBreaks;
    this.markActive = false;
    const changes = this.state.changes(lineChanges(this.state.doc, doc));
    this.dispatch({
      changes,
      selection: EditorSelection.cursor(changes.mapPos(this.point)),
      effects: this.lineSeparator.reconfigure(lineSeparatorFor(lineBreaks)),
    });
    if (forgetsUndo) this.forgetUndo();
    this.updateModified();
  }

  private forgetUndo(): void {
    this.dispatch({ effects: this.undoHistory.reconfigure([]) });
    this.dispatch({ effects: this.undoHistory.reconfigure(history()) });
  }

  moveTo(target: number | SelectionRange): void {
    const range = typeof target === "number" ? EditorSelection.cursor(target) : target;
    const moved =
      this.markActive && this.markPosition !== undefined
        ? EditorSelection.range(this.markPosition, range.head, range.goalColumn)
        : EditorSelection.cursor(range.head, range.assoc, undefined, range.goalColumn);
    this.dispatch({ selection: EditorSelection.create([moved]), scrollIntoView: true });
  }

  setMark(position: number = this.point, active = true): void {
    this.markPosition = position;
    this.markActive = active;
    this.showRegion();
  }

  exchangePointAndMark(): boolean {
    const mark = this.markPosition;
    if (mark === undefined) return false;
    this.markPosition = this.point;
    this.markActive = true;
    this.dispatch({
      selection: EditorSelection.range(this.markPosition, mark),
      scrollIntoView: true,
    });
    return true;
  }

  deactivateMark(): void {
    this.markActive = false;
    this.showRegion();
  }

  highlight(query: string | undefined): void {
    this.dispatch({ effects: setHighlightedQuery.of(query) });
  }

  markSaved(text: string, modifiedMs: number | undefined): void {
    this.saved = parseFileText(text);
    this.modifiedMs = modifiedMs;
    this.updateModified();
  }

  setLanguage(language: Extension): void {
    this.show(this.state.update({ effects: this.language.reconfigure(language) }));
  }

  setReadOnly(readOnly: boolean): void {
    if (this.state.readOnly === readOnly) return;
    this.dispatch({ effects: this.readOnly.reconfigure(EditorState.readOnly.of(readOnly)) });
  }

  setLabel(label: string): void {
    const attributes = EditorView.contentAttributes.of({ "aria-label": label });
    this.dispatch({ effects: this.label.reconfigure(attributes) });
  }

  watchModified(listener: (modified: boolean) => void): () => void {
    this.modifiedListeners.add(listener);
    listener(this.modified);
    return () => this.modifiedListeners.delete(listener);
  }

  private apply(transaction: Transaction): void {
    this.lastAction = undefined;
    this.show(transaction);
  }

  private show(transaction: Transaction): void {
    if (this.view) {
      this.view.dispatch(transaction);
      return;
    }
    this.detachedState = transaction.state;
    this.observe(transaction);
  }

  private observe(transaction: Transaction): void {
    if (transaction.docChanged || transaction.selection) this.lastAction = undefined;
    if (transaction.docChanged) {
      this.scrollPosition = this.scrollPosition?.map(transaction.changes);
      if (this.markPosition !== undefined) {
        this.markPosition = transaction.changes.mapPos(this.markPosition);
      }
      this.markActive = false;
      this.version += 1;
      this.updateModified();
      if (!this.state.selection.main.empty) this.showRegion();
    } else if (transaction.isUserEvent("select")) {
      this.followViewSelection(transaction.newSelection.main);
    }
  }

  private followViewSelection(range: SelectionRange): void {
    if (range.empty) {
      this.markActive = false;
      return;
    }
    this.markPosition = range.anchor;
    this.markActive = true;
  }

  private showRegion(): void {
    const head = this.point;
    const selection =
      this.markActive && this.markPosition !== undefined
        ? EditorSelection.range(this.markPosition, head)
        : EditorSelection.cursor(head);
    this.dispatch({ selection });
  }

  private updateModified(): void {
    const modified = !isSameFileText(this.file, this.saved);
    if (modified === this.modified) return;
    this.modified = modified;
    for (const listener of this.modifiedListeners) listener(modified);
  }
}
