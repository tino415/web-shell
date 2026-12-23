import { TerminalModes } from "./terminal-modes";

export interface OutputChunk {
  offset: number;
  data: string;
}

export class OutputBuffer {
  private chunks: OutputChunk[] = [];
  private retainedLength = 0;
  private endOffset = 0;
  private readonly modesBeforeCut = new TerminalModes();

  constructor(private readonly capacity: number) {}

  append(data: string): OutputChunk {
    const chunk = { offset: this.endOffset, data };
    this.endOffset += data.length;
    this.chunks.push(chunk);
    this.retainedLength += data.length;
    this.dropOldestBeyondCapacity();
    return chunk;
  }

  retained(): readonly OutputChunk[] {
    const restoring = this.modesBeforeCut.restoringSequence();
    if (restoring === "") return this.chunks;
    const retainedStart = this.endOffset - this.retainedLength;
    return [{ offset: retainedStart - restoring.length, data: restoring }, ...this.chunks];
  }

  get length(): number {
    return this.endOffset;
  }

  private dropOldestBeyondCapacity(): void {
    while (this.chunks.length > 0 && (this.overCapacity || !this.modesBeforeCut.atBoundary)) {
      const oldest = this.chunks[0]!;
      const excess = Math.max(0, this.retainedLength - this.capacity);
      const dropped = this.modesBeforeCut.feedPastBoundary(oldest.data, excess);
      if (dropped === oldest.data.length) this.chunks.shift();
      else this.chunks[0] = { offset: oldest.offset + dropped, data: oldest.data.slice(dropped) };
      this.retainedLength -= dropped;
    }
  }

  private get overCapacity(): boolean {
    return this.retainedLength > this.capacity;
  }
}
