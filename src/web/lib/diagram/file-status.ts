import type { Buffer, Editor } from "../kernel/contract";

export interface FileStatus {
  words: string;
  tone: "plain" | "good" | "bad";
  button?: { label: string; run(): Promise<void> };
  reveal?(): void;
}

export interface DiagramOfAFile {
  status(buffer: Buffer): FileStatus | undefined;
  example(buffer: Buffer): { button: string; text: string } | undefined;
}

const describedModes = new WeakMap<Editor, Map<string, DiagramOfAFile>>();

export function describeDiagramsOf(editor: Editor, mode: string, file: DiagramOfAFile): void {
  const described = describedModes.get(editor) ?? new Map<string, DiagramOfAFile>();
  describedModes.set(editor, described.set(mode, file));
}

export function descriptionOf(editor: Editor, buffer: Buffer): DiagramOfAFile | undefined {
  return describedModes.get(editor)?.get(buffer.mode);
}
