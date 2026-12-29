import type { SyntaxNode } from "./syntax";
import { escapeSymbolName, formatNumber, PREFIX_SYMBOL, PREFIX_TEXT } from "./tokens";
import { Cons, isLispFunction, LispSymbol, type LispValue } from "./values";

export function printValue(value: LispValue): string {
  return print(value, true);
}

export function displayValue(value: LispValue): string {
  return print(value, false);
}

export function printNode(node: SyntaxNode): string {
  switch (node.kind) {
    case "symbol":
      return escapeSymbolName(node.name);
    case "string":
      return quoteString(node.value, ONE_LINE_ESCAPES);
    case "number":
      return formatNumber(node.value);
    case "list": {
      const items = node.children.map(printNode);
      if (node.dottedTail) items.push(".", printNode(node.dottedTail));
      return `(${items.join(" ")})`;
    }
    case "vector":
      return `[${node.children.map(printNode).join(" ")}]`;
    case "prefix":
      return PREFIX_TEXT[node.prefix] + printNode(node.target);
  }
}

const PRIN1_ESCAPES: Record<string, string> = { '"': '\\"', "\\": "\\\\" };
const ONE_LINE_ESCAPES: Record<string, string> = {
  ...PRIN1_ESCAPES,
  "\n": "\\n",
  "\t": "\\t",
  "\x1b": "\\e",
};

const SHORTHAND_BY_SYMBOL = new Map(
  Object.entries(PREFIX_SYMBOL).map(([prefix, symbol]) => [
    LispSymbol.named(symbol),
    PREFIX_TEXT[prefix as keyof typeof PREFIX_TEXT],
  ]),
);

function print(value: LispValue, escape: boolean): string {
  if (value === null) return "nil";
  if (value === true) return "t";
  if (typeof value === "number") return formatNumber(value);
  if (typeof value === "string") return escape ? quoteString(value, PRIN1_ESCAPES) : value;
  if (value instanceof LispSymbol) return escape ? escapeSymbolName(value.name) : value.name;
  if (value instanceof Cons) return printList(value, escape);
  if (Array.isArray(value)) return `[${value.map((item) => print(item, escape)).join(" ")}]`;
  if (isLispFunction(value)) return `#<function ${value.name}>`;
  return `#<${value.constructor?.name ?? "object"}>`;
}

function printList(list: Cons, escape: boolean): string {
  const shorthand = list.car instanceof LispSymbol ? SHORTHAND_BY_SYMBOL.get(list.car) : undefined;
  if (shorthand && list.cdr instanceof Cons && list.cdr.cdr === null) {
    return shorthand + print(list.cdr.car, escape);
  }
  const items: string[] = [];
  let rest: LispValue = list;
  while (rest instanceof Cons) {
    items.push(print(rest.car, escape));
    rest = rest.cdr;
  }
  if (rest !== null) items.push(".", print(rest, escape));
  return `(${items.join(" ")})`;
}

function quoteString(text: string, escapes: Record<string, string>): string {
  return `"${[...text].map((char) => escapes[char] ?? char).join("")}"`;
}
