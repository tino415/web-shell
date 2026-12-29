import type { Parameter } from "./contract";
import { wrongNumberOfArguments, wrongType } from "./errors";
import { expressionParameter } from "./parameters";
import type { VariableBinding } from "./scope";
import { arrayToList, intern, listToArray, LispSymbol, type LispValue } from "./values";

export interface LambdaList {
  required: LispSymbol[];
  optional: LispSymbol[];
  rest?: LispSymbol;
}

export type ParameterMode = "required" | "optional" | "rest";

export interface ParsedParameter<Item> {
  symbol: LispSymbol;
  mode: ParameterMode;
  item: Item;
}

const OPTIONAL = intern("&optional");
const REST = intern("&rest");

export function parseLambdaList(value: LispValue): LambdaList {
  return lambdaListOf(parseParameterItems(value, symbolItem));
}

export function describeLambdaList(lambdaList: LambdaList): Parameter[] {
  return [
    ...lambdaList.required.map((symbol) => expressionParameter(symbol.name, "required")),
    ...lambdaList.optional.map((symbol) => expressionParameter(symbol.name, "optional")),
    ...(lambdaList.rest ? [expressionParameter(lambdaList.rest.name, "rest")] : []),
  ];
}

export function parseParameterItems<Item>(
  value: LispValue,
  parseItem: (item: LispValue) => { symbol: LispSymbol; item: Item },
): ParsedParameter<Item>[] {
  let mode: ParameterMode = "required";
  const parsed: ParsedParameter<Item>[] = [];
  for (const item of listToArray(value)) {
    if (item === OPTIONAL) mode = "optional";
    else if (item === REST) mode = "rest";
    else parsed.push({ ...parseItem(item), mode });
  }
  return parsed;
}

export function lambdaListOf(parameters: readonly ParsedParameter<unknown>[]): LambdaList {
  const symbolsIn = (mode: ParameterMode) =>
    parameters.filter((parameter) => parameter.mode === mode).map((parameter) => parameter.symbol);
  const [rest] = symbolsIn("rest");
  return { required: symbolsIn("required"), optional: symbolsIn("optional"), rest };
}

export function bindArguments(
  name: string,
  lambdaList: LambdaList,
  args: readonly LispValue[],
): VariableBinding[] {
  const { required, optional, rest } = lambdaList;
  const accepted = rest ? Infinity : required.length + optional.length;
  if (args.length < required.length || args.length > accepted) {
    throw wrongNumberOfArguments(name, args.length);
  }
  const positional = [...required, ...optional].map(
    (symbol, index) => [symbol, args[index] ?? null] as const,
  );
  const restBinding = rest ? [[rest, arrayToList(args.slice(positional.length))] as const] : [];
  return [...positional, ...restBinding];
}

function symbolItem(item: LispValue): { symbol: LispSymbol; item: LispSymbol } {
  if (!(item instanceof LispSymbol)) throw wrongType("symbolp", item);
  return { symbol: item, item };
}
