import { EditorBuffer } from "./buffer.svelte";
import type { Buffer, BufferKind, BufferSpec } from "./contract";

export class BufferList {
  buffers = $state.raw<readonly Buffer[]>([]);
  current = $state.raw<Buffer | undefined>(undefined);
  readonly kinds = new Map<string, BufferKind>();
  private lastId = 0;

  constructor(private readonly report: (error: unknown) => void) {}

  create(spec: BufferSpec): Buffer {
    const buffer = new EditorBuffer(++this.lastId, spec.kind, spec.content, {
      name: this.uniqueName(spec.name),
      view: spec.view ?? spec.kind,
      mode: spec.mode,
      path: spec.path,
      directory: spec.directory ?? folderOf(spec.path) ?? this.current?.directory ?? "~",
      readOnly: spec.readOnly,
    });
    this.buffers = [...this.buffers, buffer];
    return buffer;
  }

  show(buffer: Buffer): void {
    this.buffers = [buffer, ...this.buffers.filter((other) => other !== buffer)];
    this.current = buffer;
  }

  kill(buffer: Buffer): void {
    const index = this.buffers.indexOf(buffer);
    if (index === -1) return;
    const remaining = this.buffers.filter((other) => other !== buffer);
    this.buffers = remaining;
    if (this.current === buffer) this.current = remaining[index] ?? remaining[0];
    try {
      this.kinds.get(buffer.kind)?.killed?.(buffer);
    } catch (error) {
      this.report(error);
    }
  }

  showNext(): void {
    const [first, second, ...rest] = this.buffers;
    if (!first) return;
    if (!this.current) {
      this.show(first);
      return;
    }
    if (!second) return;
    this.buffers = [second, ...rest, first];
    this.current = second;
  }

  showPrevious(): void {
    const last = this.buffers.at(-1);
    if (last && this.buffers.length > 1) this.show(last);
  }

  named(name: string): Buffer | undefined {
    return this.buffers.find((buffer) => buffer.name === name);
  }

  visiting(path: string): Buffer | undefined {
    return this.buffers.find((buffer) => buffer.path === path);
  }

  private uniqueName(name: string): string {
    if (!this.named(name)) return name;
    let number = 2;
    while (this.named(`${name}<${number}>`)) number += 1;
    return `${name}<${number}>`;
  }
}

function folderOf(path: string | undefined): string | undefined {
  if (path === undefined) return undefined;
  const slash = path.lastIndexOf("/");
  if (slash === -1) return undefined;
  return slash === 0 ? "/" : path.slice(0, slash);
}
