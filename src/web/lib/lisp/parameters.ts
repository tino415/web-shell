import type { Parameter } from "./contract";
import { wrongNumberOfArguments } from "./errors";

export function parametersFrom(signature: string): Parameter[] {
  let mode: "required" | "optional" | "rest" = "required";
  const parameters: Parameter[] = [];
  for (const name of signature.split(/\s+/).filter(Boolean)) {
    if (name === "&optional") mode = "optional";
    else if (name === "&rest") mode = "rest";
    else parameters.push(expressionParameter(name, mode));
  }
  return parameters;
}

export function expressionParameter(
  name: string,
  mode: "required" | "optional" | "rest",
): Parameter {
  if (mode === "optional") return { name, kind: "expression", optional: true };
  if (mode === "rest") return { name, kind: "expression", rest: true };
  return { name, kind: "expression" };
}

export function checkArity(name: string, parameters: readonly Parameter[], count: number): void {
  const required = parameters.filter((parameter) => !parameter.optional && !parameter.rest).length;
  const accepted = parameters.some((parameter) => parameter.rest) ? Infinity : parameters.length;
  if (count < required || count > accepted) throw wrongNumberOfArguments(name, count);
}
