import type { FunctionDescription } from "../lisp/contract";
import type { Failure } from "./failures";
import { formatKeySequence, type KeySequence } from "./keys";

const mostSaidLines = 500;
const mostRowsOfWhatRan = 500;

export type PlaceOfStart =
  "button" | "menu" | "drawer" | "start" | "list" | "card" | "Run command" | "app";
export type CommandStart = PlaceOfStart | KeySequence;
export type LineSender = "shell-run" | "shell-send" | "shell-insert" | "shell-lines";

export type LogEntry = SaidLine | SentLine | RanCommand;

export interface SaidLine {
  kind: "said";
  text: string;
}

export interface SentLine {
  kind: "sent";
  sender: LineSender;
  line: string;
}

export interface RanCommand {
  kind: "ran";
  command: FunctionDescription;
  startedBy: string;
  at: Date;
  times: number;
  lines: SentLine[];
  failure?: Failure;
}

export interface CommandRun {
  entry: RanCommand;
  readonly startedAt: Date;
  repeatOfTheRunAt?: Date;
}

export class RanLog {
  private readonly kept: LogEntry[] = [];
  private running: CommandRun[] = [];

  get entries(): readonly LogEntry[] {
    return this.kept;
  }

  said(text: string): void {
    this.kept.push({ kind: "said", text });
    this.dropTheOldestSaidLine();
  }

  started(command: FunctionDescription, start: CommandStart): CommandRun {
    const startedBy = typeof start === "string" ? start : formatKeySequence(start);
    const run = this.repeatedRun(command, startedBy) ?? this.newRun(command, startedBy);
    this.running.push(run);
    this.dropTheOldestThatRan();
    return run;
  }

  sent(sender: LineSender, line: string): void {
    const sentLine: SentLine = { kind: "sent", sender, line };
    const run = this.running.at(-1);
    if (run) this.entryOfItsOwn(run).lines.push(sentLine);
    else this.kept.push(sentLine);
    this.dropTheOldestThatRan();
  }

  failed(run: CommandRun, failure: Failure): void {
    this.entryOfItsOwn(run).failure = failure;
    this.dropTheOldestThatRan();
  }

  ended(run: CommandRun): void {
    this.running = this.running.filter((other) => other !== run);
    this.dropTheOldestThatRan();
  }

  latestRunOf(name: string): CommandRun | undefined {
    return this.running.findLast(({ entry }) => entry.command.name === name);
  }

  private repeatedRun(command: FunctionDescription, startedBy: string): CommandRun | undefined {
    const entry = this.kept.at(-1);
    if (entry?.kind !== "ran" || !this.hasEndedWithNothingToShow(entry)) return undefined;
    if (entry.command.name !== command.name || entry.startedBy !== startedBy) return undefined;
    const run = { entry, startedAt: new Date(), repeatOfTheRunAt: entry.at };
    entry.times += 1;
    entry.at = run.startedAt;
    return run;
  }

  private hasEndedWithNothingToShow(entry: RanCommand): boolean {
    return !this.isRunning(entry) && entry.lines.length === 0 && entry.failure === undefined;
  }

  private isRunning(entry: LogEntry): boolean {
    return this.running.some((run) => run.entry === entry);
  }

  private newRun(command: FunctionDescription, startedBy: string): CommandRun {
    const startedAt = new Date();
    const entry = entryOf(command, startedBy, startedAt);
    this.kept.push(entry);
    return { entry, startedAt };
  }

  private entryOfItsOwn(run: CommandRun): RanCommand {
    if (run.repeatOfTheRunAt) this.takeOutOfTheCount(run, run.repeatOfTheRunAt);
    return run.entry;
  }

  private takeOutOfTheCount(run: CommandRun, runBefore: Date): void {
    const counted = run.entry;
    counted.times -= 1;
    counted.at = runBefore;
    run.entry = entryOf(counted.command, counted.startedBy, run.startedAt);
    run.repeatOfTheRunAt = undefined;
    this.kept.splice(this.kept.indexOf(counted) + 1, 0, run.entry);
  }

  private dropTheOldestSaidLine(): void {
    const isSaid = ({ kind }: LogEntry) => kind === "said";
    if (this.kept.filter(isSaid).length > mostSaidLines)
      this.kept.splice(this.kept.findIndex(isSaid), 1);
  }

  private dropTheOldestThatRan(): void {
    while (this.rowsOfWhatRan() > mostRowsOfWhatRan) {
      const index = this.kept.findIndex((entry) => this.hasSomethingToDrop(entry));
      const oldest = this.kept[index];
      if (!oldest) return;
      if (oldest.kind === "ran" && this.isRunning(oldest)) oldest.lines.shift();
      else this.kept.splice(index, 1);
    }
  }

  private hasSomethingToDrop(entry: LogEntry): boolean {
    if (entry.kind === "said") return false;
    return entry.kind === "sent" || !this.isRunning(entry) || entry.lines.length > 1;
  }

  private rowsOfWhatRan(): number {
    return this.kept.reduce((rows, entry) => rows + rowsOf(entry), 0);
  }
}

function entryOf(command: FunctionDescription, startedBy: string, at: Date): RanCommand {
  return { kind: "ran", command, startedBy, at, times: 1, lines: [] };
}

function rowsOf(entry: LogEntry): number {
  if (entry.kind === "said") return 0;
  return entry.kind === "ran" ? 1 + entry.lines.length : 1;
}
