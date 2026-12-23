export interface OutputChunk {
  offset: number;
  data: string;
}

export class OutputBuffer {
  private chunks: OutputChunk[] = [];
  private retainedLength = 0;
  private endOffset = 0;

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
    return this.chunks;
  }

  get length(): number {
    return this.endOffset;
  }

  private dropOldestBeyondCapacity(): void {
    while (this.retainedLength > this.capacity) {
      const oldest = this.chunks[0]!;
      const excess = this.retainedLength - this.capacity;
      if (oldest.data.length <= excess) {
        this.chunks.shift();
        this.retainedLength -= oldest.data.length;
      } else {
        this.chunks[0] = { offset: oldest.offset + excess, data: oldest.data.slice(excess) };
        this.retainedLength -= excess;
      }
    }
  }
}
