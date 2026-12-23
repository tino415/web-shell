import { quoteWord } from "../../shared/shell";

export interface SplitPath {
  directory: string;
  base: string;
}

export function splitPath(path: string): SplitPath {
  const afterLastSlash = path.lastIndexOf("/") + 1;
  return { directory: path.slice(0, afterLastSlash), base: path.slice(afterLastSlash) };
}

export function spellPath(path: string): string {
  if (path.startsWith("~/")) return path === "~/" ? path : `~/${quoteWord(path.slice(2))}`;
  if (path.startsWith("-")) return quoteWord(`./${path}`);
  return quoteWord(path);
}

export function isShownFor(name: string, typedBase: string): boolean {
  return !name.startsWith(".") || typedBase.startsWith(".");
}

export function splitAtWordbreak(value: string): { prefix: string; rest: string } {
  const afterBreak = Math.max(value.lastIndexOf("="), value.lastIndexOf(":")) + 1;
  return { prefix: value.slice(0, afterBreak), rest: value.slice(afterBreak) };
}

export function byName<T>(nameOf: (item: T) => string): (a: T, b: T) => number {
  return (a, b) => {
    const [first, second] = [nameOf(a), nameOf(b)];
    return first < second ? -1 : first > second ? 1 : 0;
  };
}
