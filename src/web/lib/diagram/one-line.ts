export function isOneLineOfText(text: string): boolean {
  return !text.includes("\n");
}

export function writtenOnOneLine(words: string): string {
  return words.replaceAll("\\", "\\\\").replaceAll("\n", "\\n");
}

export function readFromOneLine(line: string): string {
  return line.replace(/\\(.)/g, (_, escaped: string) => (escaped === "n" ? "\n" : escaped));
}
