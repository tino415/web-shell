import type { Buffer, Editor } from "../kernel/contract";
import { baseName, parentOf } from "../machine/paths";
import { languageOfMode, languageOfPath, type Language } from "./languages";
import { TextBuffer } from "./text-buffer.svelte";

export const textKind = "text";

export interface TextBufferSpec {
  path?: string;
  name?: string;
  mode?: string;
  directory?: string;
  text: string;
  savedText?: string;
  modifiedMs?: number;
  point?: number;
}

export async function createTextBuffer(editor: Editor, spec: TextBufferSpec): Promise<Buffer> {
  const language = languageOf(spec);
  const content = new TextBuffer({
    text: spec.text,
    savedText: spec.savedText ?? spec.text,
    point: spec.point,
    modifiedMs: spec.modifiedMs,
  });
  const buffer = editor.createBuffer({
    kind: textKind,
    name: spec.name ?? (spec.path ? baseName(spec.path) : "untitled"),
    mode: spec.mode ?? language.mode,
    content,
    path: spec.path,
    directory: spec.directory ?? (spec.path ? parentOf(spec.path) : editor.current?.directory),
  });
  content.watchModified((modified) => {
    buffer.modified = modified;
  });
  await loadLanguage(content, language);
  return buffer;
}

export async function loadLanguage(content: TextBuffer, language: Language): Promise<void> {
  if (!language.load) {
    content.setLanguage([]);
    return;
  }
  try {
    content.setLanguage(await language.load());
  } catch {
    content.setLanguage([]);
  }
}

export function textContentOf(buffer: Buffer): TextBuffer | undefined {
  return buffer.content instanceof TextBuffer ? buffer.content : undefined;
}

function languageOf(spec: TextBufferSpec): Language {
  if (spec.mode) return languageOfMode(spec.mode);
  return spec.path ? languageOfPath(spec.path) : languageOfMode("text-mode");
}
