import { argsOutOfRange, errorValueMessage } from "../errors";
import { symbolValue } from "../forms";
import { displayValue, printValue } from "../printer";
import { arrayToList, LispSymbol, type LispValue } from "../values";
import {
  builtinsIn,
  integerArgument,
  numberArgument,
  properListItems,
  sequenceItems,
  stringArgument,
  textOf,
} from "./arguments";
import { formatString } from "./format";

const define = builtinsIn("Strings");
const DEFAULT_SEPARATORS = "[ \\f\\t\\n\\r\\v]+";
const DEFAULT_TRIM = "[ \\t\\n\\r]+";

export const stringBuiltins = [
  define(
    "concat",
    "&rest sequences",
    "Join strings (or sequences of characters) into one string.",
    (...sequences) => sequences.map(textOfSequence).join(""),
  ),
  define(
    "format",
    "template &rest objects",
    "Fill TEMPLATE: %s shows an object, %S prints it readably, %d an integer, %% a percent sign.",
    (template, ...objects) => formatString(stringArgument(template), objects),
  ),
  define(
    "substring",
    "string &optional from to",
    "Return the part of STRING from index FROM to TO; negative indexes count from the end.",
    (text, from = null, to = null) => {
      const characters = [...stringArgument(text)];
      const start = indexFromEnd(from, 0, characters.length);
      const end = indexFromEnd(to, characters.length, characters.length);
      if (start < 0 || end > characters.length || start > end) throw argsOutOfRange(text, from, to);
      return characters.slice(start, end).join("");
    },
  ),
  define(
    "string-trim",
    "string &optional trim-left trim-right",
    "Remove whitespace, or text matching the JavaScript regexps TRIM-LEFT and TRIM-RIGHT, from both ends of STRING.",
    (text, left = null, right = null) => trimText(stringArgument(text), left, right),
  ),
  define(
    "split-string",
    "string &optional separators omit-nulls trim",
    "Split STRING at matches of the JavaScript regexp SEPARATORS (whitespace by default, dropping empty parts).",
    (text, separators = null, omitNulls = null, trim = null) => {
      const pattern = new RegExp(
        separators === null ? DEFAULT_SEPARATORS : stringArgument(separators),
      );
      const parts = stringArgument(text)
        .split(pattern)
        .map((part) => (trim === null ? part : trimText(part, trim, trim)));
      const dropEmpty = separators === null || omitNulls !== null;
      return arrayToList(dropEmpty ? parts.filter((part) => part !== "") : parts);
    },
  ),
  define(
    "string-join",
    "strings &optional separator",
    "Join the list STRINGS with SEPARATOR between them.",
    (strings, separator = null) =>
      properListItems(strings)
        .map(stringArgument)
        .join(separator === null ? "" : stringArgument(separator)),
  ),
  define("upcase", "object", "Return the string or character OBJECT in upper case.", (value) =>
    mapCase(value, (text) => text.toUpperCase()),
  ),
  define("downcase", "object", "Return the string or character OBJECT in lower case.", (value) =>
    mapCase(value, (text) => text.toLowerCase()),
  ),
  define(
    "capitalize",
    "object",
    "Return OBJECT with each word starting in upper case and going on in lower case.",
    (value) =>
      mapCase(value, (text) =>
        text.replace(
          /[\p{L}\p{N}]+/gu,
          (word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase(),
        ),
      ),
  ),
  define(
    "string-prefix-p",
    "prefix string &optional ignore-case",
    "Return t if STRING starts with PREFIX.",
    (prefix, text, ignoreCase = null) =>
      comparable(text, ignoreCase).startsWith(comparable(prefix, ignoreCase)),
  ),
  define(
    "string-suffix-p",
    "suffix string &optional ignore-case",
    "Return t if STRING ends with SUFFIX.",
    (suffix, text, ignoreCase = null) =>
      comparable(text, ignoreCase).endsWith(comparable(suffix, ignoreCase)),
  ),
  define(
    "string-search",
    "needle haystack &optional start",
    "Return the index of the first NEEDLE in HAYSTACK at or after START, or nil.",
    (needle, haystack, start = null) => {
      const index = stringArgument(haystack).indexOf(
        stringArgument(needle),
        start === null ? 0 : integerArgument(start),
      );
      return index === -1 ? null : index;
    },
  ),
  define(
    "string-match-p",
    "regexp string &optional start",
    "Return the index of the first match of the JavaScript regexp REGEXP in STRING at or after START, or nil.",
    (regexp, text, start = null) => {
      const from = start === null ? 0 : integerArgument(start);
      const index = stringArgument(text)
        .slice(from)
        .search(new RegExp(stringArgument(regexp)));
      return index === -1 ? null : index + from;
    },
  ),
  define(
    "replace-regexp-in-string",
    "regexp replacement string",
    "Replace each match of the JavaScript regexp REGEXP in STRING by REPLACEMENT, where $1 and $& refer to the match.",
    (regexp, replacement, text) =>
      stringArgument(text).replace(
        new RegExp(stringArgument(regexp), "g"),
        stringArgument(replacement),
      ),
  ),
  define(
    "string-replace",
    "from to in",
    "Replace each FROM in the string IN by TO, literally.",
    (from, to, text) =>
      stringArgument(text).replaceAll(stringArgument(from), () => stringArgument(to)),
  ),
  define(
    "string=",
    "a b",
    "Return t if the strings (or symbol names) A and B are equal.",
    (a, b) => textOf(a) === textOf(b),
  ),
  define(
    "string<",
    "a b",
    "Return t if A sorts before B, comparing characters by code.",
    (a, b) => textOf(a) < textOf(b),
  ),
  define(
    "string-empty-p",
    "string",
    "Return t if STRING is empty.",
    (text) => stringArgument(text) === "",
  ),
  define("symbol-name", "symbol", "Return the name of SYMBOL.", (symbol) => {
    if (symbol === null || symbol === true || symbol instanceof LispSymbol) return textOf(symbol);
    return stringArgument(symbol);
  }),
  define(
    "intern",
    "name",
    "Return the symbol called NAME.",
    (name) => symbolValue(stringArgument(name)) ?? null,
  ),
  define(
    "prin1-to-string",
    "object &optional noescape",
    "Return the printed text of OBJECT, readable unless NOESCAPE.",
    (value, noEscape = null) => (noEscape === null ? printValue(value) : displayValue(value)),
  ),
  define(
    "error-message-string",
    "error",
    "Return the message of ERROR, a (CONDITION . DATA) value from condition-case.",
    (error) => errorValueMessage(error),
  ),
];

function textOfSequence(value: LispValue): string {
  if (typeof value === "string") return value;
  return String.fromCodePoint(...sequenceItems(value).map(numberArgument));
}

function indexFromEnd(value: LispValue, fallback: number, length: number): number {
  if (value === null) return fallback;
  const index = integerArgument(value);
  return index < 0 ? length + index : index;
}

function trimText(text: string, left: LispValue, right: LispValue): string {
  const leftPattern = left === null ? DEFAULT_TRIM : stringArgument(left);
  const rightPattern = right === null ? DEFAULT_TRIM : stringArgument(right);
  return text
    .replace(new RegExp(`^(?:${leftPattern})`), "")
    .replace(new RegExp(`(?:${rightPattern})$`), "");
}

function mapCase(value: LispValue, change: (text: string) => string): LispValue {
  if (typeof value === "number") return change(String.fromCodePoint(value)).codePointAt(0) ?? value;
  return change(stringArgument(value));
}

function comparable(value: LispValue, ignoreCase: LispValue): string {
  const text = stringArgument(value);
  return ignoreCase === null ? text : text.toLowerCase();
}
