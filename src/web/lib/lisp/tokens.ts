import type { PrefixKind } from "./syntax";

const DELIMITERS = new Set([
  " ",
  "\t",
  "\n",
  "\r",
  "\f",
  "(",
  ")",
  "[",
  "]",
  '"',
  "'",
  ";",
  "`",
  ",",
]);
const NUMBER = /^[+-]?(?:\d+\.?\d*(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?)$/;

export const PREFIX_TEXT: Record<PrefixKind, string> = {
  quote: "'",
  backquote: "`",
  unquote: ",",
  "unquote-splicing": ",@",
  function: "#'",
};

export const PREFIX_SYMBOL: Record<PrefixKind, string> = {
  quote: "quote",
  backquote: "`",
  unquote: ",",
  "unquote-splicing": ",@",
  function: "function",
};

export function isDelimiter(char: string | undefined): boolean {
  return char === undefined || DELIMITERS.has(char);
}

export function looksLikeNumber(token: string): boolean {
  return NUMBER.test(token);
}

export function formatNumber(value: number): string {
  if (Number.isNaN(value)) return "0.0e+NaN";
  if (value === Infinity) return "1.0e+INF";
  if (value === -Infinity) return "-1.0e+INF";
  return String(value);
}

export function escapeSymbolName(name: string): string {
  if (name === "") return "##";
  const escaped = [...name]
    .map((char) => (DELIMITERS.has(char) || char === "\\" ? `\\${char}` : char))
    .join("");
  const startsAmbiguously = looksLikeNumber(name) || name === "." || /^[?#]/.test(name);
  return startsAmbiguously ? `\\${escaped}` : escaped;
}
