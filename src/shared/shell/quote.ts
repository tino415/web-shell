import { scanWord, type WordPart } from "./word";

export function quoteWord(text: string): string {
  if (text === "") return "''";
  if (safeBareWord.test(text)) return text;
  if (/[\n\r]/.test(text)) return quoteOnOneLine(text);
  const singleQuoted = `'${text.replaceAll("'", "'\\''")}'`;
  return singleQuoted.replace(/^''(?=.)/, "").replace(/(?<=.)''$/, "");
}

function quoteOnOneLine(text: string): string {
  const escaped = text.replace(/[\\']/g, "\\$&").replaceAll("\n", "\\n").replaceAll("\r", "\\r");
  return `$'${escaped}'`;
}

export function unquoteWord(raw: string): string {
  return scanWhole(raw)
    .parts.map((part) => (part.kind === "literal" ? part.value : part.raw))
    .join("");
}

export function isPlainLiteral(raw: string): boolean {
  const scanned = scanWhole(raw);
  return scanned.isOneFinishedWord && scanned.parts.every((part) => part.kind === "literal");
}

const safeBareWord = /^[\p{L}\p{M}\p{N}_@%+=:,./-]+$/u;

function scanWhole(raw: string): { parts: WordPart[]; isOneFinishedWord: boolean } {
  const parts: WordPart[] = [];
  let isOneFinishedWord = true;
  let i = 0;
  while (i < raw.length) {
    const word = scanWord(raw, i);
    parts.push(...word.parts);
    if (word.unclosed.length > 0) isOneFinishedWord = false;
    i = word.end;
    const separator = raw[i];
    if (separator !== undefined) {
      parts.push({ kind: "literal", value: separator });
      isOneFinishedWord = false;
      i++;
    }
  }
  return { parts, isOneFinishedWord };
}
