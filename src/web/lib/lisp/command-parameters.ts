import type { Parameter, ParameterKind } from "./contract";
import { errorWithMessage, wrongType } from "./errors";
import { lambdaListOf, parseParameterItems, type LambdaList } from "./lambda-list";
import { listToArray, LispSymbol, type LispValue } from "./values";

const PARAMETER_KINDS: Record<ParameterKind, true> = {
  string: true,
  number: true,
  boolean: true,
  file: true,
  directory: true,
  buffer: true,
  command: true,
  function: true,
  variable: true,
  key: true,
  choice: true,
  expression: true,
};

export interface CommandParameters {
  lambdaList: LambdaList;
  parameters: Parameter[];
}

export function parseCommandParameters(value: LispValue): CommandParameters {
  const parsed = parseParameterItems(value, parseCommandParameter);
  return {
    lambdaList: lambdaListOf(parsed),
    parameters: parsed.map(({ item, mode }) => {
      if (mode === "optional") return { ...item, optional: true };
      if (mode === "rest") return { ...item, rest: true };
      return item;
    }),
  };
}

export function promptFor(name: string): string {
  const words = name.replaceAll("-", " ");
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}: `;
}

function parseCommandParameter(item: LispValue): { symbol: LispSymbol; item: Parameter } {
  if (item instanceof LispSymbol) {
    return {
      symbol: item,
      item: { name: item.name, kind: "string", prompt: promptFor(item.name) },
    };
  }
  const [symbol = null, kindSymbol = null, prompt = null, ...choices] = listToArray(item);
  if (!(symbol instanceof LispSymbol)) throw wrongType("symbolp", symbol);
  const kind = parameterKind(kindSymbol);
  if (prompt !== null && typeof prompt !== "string") throw wrongType("stringp", prompt);
  const parameter: Parameter = {
    name: symbol.name,
    kind,
    prompt: prompt ?? promptFor(symbol.name),
  };
  if (kind === "choice") parameter.choices = choices.map(choiceText);
  return { symbol, item: parameter };
}

function parameterKind(value: LispValue): ParameterKind {
  if (!(value instanceof LispSymbol)) throw wrongType("symbolp", value);
  if (!(value.name in PARAMETER_KINDS)) {
    throw errorWithMessage("error", `Unknown parameter kind: ${value.name}`);
  }
  return value.name as ParameterKind;
}

function choiceText(value: LispValue): string {
  if (typeof value !== "string") throw wrongType("stringp", value);
  return value;
}
