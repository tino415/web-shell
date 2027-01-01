import type { FunctionDescription, Parameter } from "../lisp";
import { textKind } from "./projection";

export function callTemplate(description: FunctionDescription): string {
  const placeholders = requiredParameters(description).map(placeholderFor);
  return `(${[description.name, ...placeholders].join(" ")})`;
}

export function requiredParameters(description: FunctionDescription): Parameter[] {
  return description.parameters.filter((parameter) => !parameter.optional && !parameter.rest);
}

function placeholderFor(parameter: Parameter): string {
  if (textKind(parameter.kind)) return '""';
  if (parameter.kind === "number") return "0";
  return "nil";
}
