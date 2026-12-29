import { Cons, LispSymbol, type LispValue } from "../values";
import { builtinsIn, symbolArgument } from "./arguments";
import { eq, equal } from "./equality";
import type { Builtin, LibraryHost } from "./host";

const define = builtinsIn("Logic");

export function logicBuiltins(host: LibraryHost): Builtin[] {
  return [
    define("not", "object", "Return t if OBJECT is nil.", (value) => value === null),
    define("null", "object", "Return t if OBJECT is nil.", (value) => value === null),
    define("eq", "a b", "Return t if A and B are the same object.", (a, b) => eq(a, b)),
    define("equal", "a b", "Return t if A and B have the same structure and contents.", (a, b) =>
      equal(a, b),
    ),
    define(
      "stringp",
      "object",
      "Return t if OBJECT is a string.",
      (value) => typeof value === "string",
    ),
    define(
      "symbolp",
      "object",
      "Return t if OBJECT is a symbol, nil and t included.",
      isSymbolValue,
    ),
    define(
      "consp",
      "object",
      "Return t if OBJECT is a cons cell.",
      (value) => value instanceof Cons,
    ),
    define(
      "listp",
      "object",
      "Return t if OBJECT is a list, nil included.",
      (value) => value === null || value instanceof Cons,
    ),
    define("functionp", "object", "Return t if OBJECT can be called with funcall.", (value) =>
      host.isCallableValue(value),
    ),
    define(
      "booleanp",
      "object",
      "Return t if OBJECT is nil or t.",
      (value) => value === null || value === true,
    ),
    define(
      "keywordp",
      "object",
      "Return t if OBJECT is a keyword such as :label.",
      (value) => value instanceof LispSymbol && value.isKeyword,
    ),
    define(
      "boundp",
      "symbol",
      "Return t if SYMBOL has a value as a variable.",
      (symbol) =>
        symbol === null || symbol === true || host.isVariableBound(symbolArgument(symbol)),
    ),
    define(
      "fboundp",
      "symbol",
      "Return t if SYMBOL has a function definition.",
      (symbol) => symbol instanceof LispSymbol && host.isFunctionBound(symbol),
    ),
    define("identity", "object", "Return OBJECT.", (value) => value),
    define("ignore", "&rest arguments", "Ignore ARGUMENTS and return nil.", () => null),
  ];
}

function isSymbolValue(value: LispValue): boolean {
  return value === null || value === true || value instanceof LispSymbol;
}
