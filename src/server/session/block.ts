import type { BlockSignal, BlockState, BlockSummary, TerminalSize } from "../../shared/protocol";
import type { BlockExit, BlockProcess } from "../target/target";
import { OutputBuffer, type OutputChunk } from "./output-buffer";

export interface BlockOptions {
  outputCapacity: number;
  flushIntervalMs: number;
  now: () => number;
}

export interface BlockListeners {
  output(chunk: OutputChunk): void;
  exited(exit: BlockExit): void;
}

export class Block {
  private state: BlockState = { status: "running" };
  private readonly output: OutputBuffer;
  private pendingOutput = "";
  private flushTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly fields: Omit<BlockSummary, "state">,
    private readonly process: BlockProcess,
    private readonly options: BlockOptions,
    private readonly listeners: BlockListeners,
  ) {
    this.output = new OutputBuffer(options.outputCapacity);
    process.onOutput((data) => this.receiveOutput(data));
    process.onExit((exit) => this.finish(exit));
  }

  get id(): string {
    return this.fields.id;
  }

  get isRunning(): boolean {
    return this.state.status === "running";
  }

  summary(): BlockSummary {
    return { ...this.fields, size: { ...this.fields.size }, state: this.state };
  }

  bufferedOutput(): readonly OutputChunk[] {
    return this.output.retained();
  }

  write(data: string): void {
    if (this.isRunning) this.process.write(data);
  }

  resize(size: TerminalSize): void {
    if (!this.isRunning) return;
    this.fields.size = { ...size };
    this.process.resize(size);
  }

  signal(signal: BlockSignal): void {
    if (this.isRunning) this.process.signal(signal);
  }

  private receiveOutput(data: string): void {
    if (!this.isRunning || data.length === 0) return;
    this.pendingOutput += data;
    this.flushTimer ??= setTimeout(() => this.flushOutput(), this.options.flushIntervalMs);
  }

  private flushOutput(): void {
    clearTimeout(this.flushTimer);
    this.flushTimer = undefined;
    if (this.pendingOutput.length === 0) return;
    const chunk = this.output.append(this.pendingOutput);
    this.pendingOutput = "";
    this.listeners.output(chunk);
  }

  private finish(exit: BlockExit): void {
    if (!this.isRunning) return;
    this.flushOutput();
    this.state = {
      status: "exited",
      exitCode: exit.exitCode,
      signal: exit.signal,
      endedAt: this.options.now(),
    };
    this.listeners.exited(exit);
  }
}
