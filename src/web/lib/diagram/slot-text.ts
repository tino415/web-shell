import { displayValue, isSymbol, printValue, type LispValue, type ParameterKind } from "../lisp";
import { textKind } from "./projection";

export function slotTextFor(value: LispValue, kind: ParameterKind): string {
  if (textKind(kind)) return printValue(typeof value === "string" ? value : displayValue(value));
  if (kind === "number")
    return typeof value === "number" ? String(value) : displayValue(value).trim();
  if (kind === "command" || kind === "function" || kind === "variable") {
    return `'${isSymbol(value) ? value.name : displayValue(value)}`;
  }
  if (kind === "boolean") return value === null ? "nil" : "t";
  return typeof value === "string" ? value : printValue(value);
}
