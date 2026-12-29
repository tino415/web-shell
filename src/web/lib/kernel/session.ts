import type { Buffer, BufferKind, SavedSession } from "./contract";

export type SavedBuffer = SavedSession["buffers"][number];

export function sessionOf(
  buffers: readonly Buffer[],
  current: Buffer | undefined,
  kinds: ReadonlyMap<string, BufferKind>,
): SavedSession {
  const session: SavedSession = { buffers: [], current: -1 };
  for (const buffer of buffers) {
    const kind = kinds.get(buffer.kind);
    if (!kind?.saved) continue;
    const saved = kind.saved(buffer);
    if (saved === undefined) continue;
    if (buffer === current) session.current = session.buffers.length;
    session.buffers.push({ kind: buffer.kind, saved });
  }
  return session;
}

export async function restoredBuffers(
  session: SavedSession,
  kinds: ReadonlyMap<string, BufferKind>,
  reportFailure: (entry: SavedBuffer, error: unknown) => void,
): Promise<(Buffer | undefined)[]> {
  const restored: (Buffer | undefined)[] = [];
  for (const entry of session.buffers) {
    restored.push(await restoredBuffer(entry, kinds, reportFailure));
  }
  return restored;
}

export function nameOfSavedBuffer(entry: SavedBuffer): string {
  const { name, path } = (entry.saved ?? {}) as { name?: unknown; path?: unknown };
  if (typeof name === "string") return name;
  if (typeof path === "string") return path;
  return `a ${entry.kind} buffer`;
}

async function restoredBuffer(
  entry: SavedBuffer,
  kinds: ReadonlyMap<string, BufferKind>,
  reportFailure: (entry: SavedBuffer, error: unknown) => void,
): Promise<Buffer | undefined> {
  const kind = kinds.get(entry.kind);
  if (!kind?.restore) return undefined;
  try {
    return await kind.restore(entry.saved);
  } catch (error) {
    reportFailure(entry, error);
    return undefined;
  }
}
