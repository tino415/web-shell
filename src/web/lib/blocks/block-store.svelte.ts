import type { BlockId, BlockState, BlockSummary, TerminalSize } from "../../../shared/protocol";
import type { OutputRenderer } from "../output/output-renderer";
import type { RenderedOutput } from "../output/rendered-output";
import {
  nothingReceived,
  receiveChunk,
  type OutputChunk,
  type ReceivedOutput,
} from "./received-output";

export type BlockEnd = Extract<BlockState, { status: "exited" }>;

interface EndAwaited {
  blockId: BlockId;
  tell(end: BlockEnd | "lost"): void;
}

export class BlockStore {
  blocks = $state.raw<ClientBlock[]>([]);
  private listed = false;
  private replaying = false;
  private renderQueue: ClientBlock[] = [];
  private rendering = false;
  private endsAwaited: EndAwaited[] = [];

  constructor(private readonly renderer: OutputRenderer) {}

  find(blockId: BlockId): ClientBlock | undefined {
    return this.blocks.find((block) => block.id === blockId);
  }

  hasEnded(blockId: BlockId): boolean {
    const block = this.find(blockId);
    return block ? !block.isRunning : this.listed;
  }

  endOf(blockId: BlockId): Promise<BlockEnd | "lost"> {
    return new Promise((tell) => {
      this.endsAwaited.push({ blockId, tell });
      this.tellTheEnds();
    });
  }

  get isListed(): boolean {
    return this.listed;
  }

  get running(): ClientBlock[] {
    return this.blocks.filter((block) => block.isRunning);
  }

  attached(summaries: BlockSummary[]): void {
    this.listed = true;
    this.replaying = true;
    this.blocks = summaries
      .map((summary) => {
        const known = this.find(summary.id);
        if (!known) return new ClientBlock(summary);
        known.summary = summary;
        return known;
      })
      .sort(byStart);
    this.tellTheEnds();
  }

  replayed(): void {
    this.replaying = false;
    this.renderFinished(this.blocks.filter((block) => block.awaitsRendering).reverse());
  }

  started(summary: BlockSummary): void {
    if (this.find(summary.id)) return;
    this.blocks = [...this.blocks, new ClientBlock(summary)].sort(byStart);
  }

  output(blockId: BlockId, chunk: OutputChunk): void {
    this.find(blockId)?.receive(chunk);
  }

  exited(summary: BlockSummary): void {
    const block = this.find(summary.id);
    if (!block) return;
    block.summary = summary;
    if (!this.replaying) this.renderFinished([block]);
    this.tellTheEnds();
  }

  removed(blockId: BlockId): void {
    this.blocks = this.blocks.filter((block) => block.id !== blockId);
    this.tellTheEnds();
  }

  resized(blockId: BlockId, size: TerminalSize): void {
    const block = this.find(blockId);
    if (block?.isRunning) block.summary = { ...block.summary, size };
  }

  clear(): void {
    this.blocks = [];
    this.renderQueue = [];
    this.listed = false;
    this.replaying = false;
    this.tellTheEnds();
  }

  private tellTheEnds(): void {
    const stillRunning: EndAwaited[] = [];
    for (const awaited of this.endsAwaited) {
      const state = this.find(awaited.blockId)?.summary.state;
      if (state?.status === "running") stillRunning.push(awaited);
      else awaited.tell(state ?? "lost");
    }
    this.endsAwaited = stillRunning;
  }

  private renderFinished(blocks: ClientBlock[]): void {
    this.renderQueue = [...blocks, ...this.renderQueue];
    if (!this.rendering) void this.renderQueued();
  }

  private async renderQueued(): Promise<void> {
    this.rendering = true;
    try {
      for (let block = this.renderQueue.shift(); block; block = this.renderQueue.shift()) {
        if (!block.awaitsRendering || !this.blocks.includes(block)) continue;
        block.finish(await this.renderer.render(block.receivedData, block.summary.size));
      }
    } finally {
      this.rendering = false;
    }
  }
}

export class ClientBlock {
  summary: BlockSummary;
  cut = $state(false);
  rendered = $state.raw<RenderedOutput | undefined>(undefined);
  private received: ReceivedOutput = nothingReceived;
  private readonly outputListeners = new Set<(data: string) => void>();

  constructor(summary: BlockSummary) {
    this.summary = $state.raw(summary);
  }

  get id(): BlockId {
    return this.summary.id;
  }

  get isRunning(): boolean {
    return this.summary.state.status === "running";
  }

  get awaitsRendering(): boolean {
    return !this.isRunning && this.rendered === undefined;
  }

  get receivedData(): string {
    return this.received.data;
  }

  get outputIsCut(): boolean {
    return this.cut || (this.rendered?.linesDropped ?? false);
  }

  onOutput(listener: (data: string) => void): () => void {
    this.outputListeners.add(listener);
    return () => this.outputListeners.delete(listener);
  }

  receive(chunk: OutputChunk): void {
    if (this.rendered) return;
    const { output, appended } = receiveChunk(this.received, chunk);
    this.received = output;
    if (output.cut !== this.cut) this.cut = output.cut;
    if (appended === "") return;
    for (const listener of this.outputListeners) listener(appended);
  }

  finish(rendered: RenderedOutput): void {
    this.rendered = rendered;
    this.received = { ...this.received, data: "" };
  }
}

function byStart(a: ClientBlock, b: ClientBlock): number {
  return a.summary.startedAt - b.summary.startedAt;
}
