import { LispError } from "./contract";
import { displayValue, printValue } from "./printer";
import { intern, isCons, list, listToArray, LispSymbol, type LispValue } from "./values";

export class ThrowSignal {
  constructor(
    readonly tag: LispValue,
    readonly value: LispValue,
  ) {}
}

export function signal(condition: string, data: LispValue = null): LispError {
  return new LispError(condition, errorMessage(condition, data), data);
}

export function errorWithMessage(condition: "error" | "user-error", message: string): LispError {
  return new LispError(condition, message, list(message));
}

export const voidFunction = (name: LispValue) => signal("void-function", list(name));
export const voidVariable = (symbol: LispSymbol) => signal("void-variable", list(symbol));
export const invalidFunction = (value: LispValue) => signal("invalid-function", list(value));
export const wrongType = (predicate: string, value: LispValue) =>
  signal("wrong-type-argument", list(intern(predicate), value));
export const wrongNumberOfArguments = (name: string, count: number) =>
  signal("wrong-number-of-arguments", list(intern(name), count));
export const argsOutOfRange = (...values: LispValue[]) =>
  signal("args-out-of-range", list(...values));
export const quit = () => new LispError("quit", "Quit");

export function asLispThrowable(error: unknown): LispError | ThrowSignal {
  if (error instanceof LispError || error instanceof ThrowSignal) return error;
  if (error instanceof RangeError && /call stack/i.test(error.message)) {
    return signal("excessive-lisp-nesting");
  }
  return errorWithMessage("error", error instanceof Error ? error.message : String(error));
}

export function conditionMatches(handlerCondition: LispValue, condition: string): boolean {
  if (handlerCondition === true) return true;
  if (!(handlerCondition instanceof LispSymbol)) return false;
  if (handlerCondition.name === "error") return condition !== "quit";
  return handlerCondition.name === condition;
}

export function errorMessage(condition: string, data: LispValue): string {
  const items = isCons(data) ? listToArray(data) : data === null ? [] : [data];
  const [first] = items;
  if ((condition === "error" || condition === "user-error") && typeof first === "string") {
    return first;
  }
  const title = CONDITION_TITLES[condition] ?? condition;
  return items.length === 0 ? title : `${title}: ${items.map(printValue).join(", ")}`;
}

export function errorValueMessage(error: LispValue): string {
  if (!isCons(error)) return displayValue(error);
  const condition = error.car instanceof LispSymbol ? error.car.name : displayValue(error.car);
  return errorMessage(condition, error.cdr);
}

const CONDITION_TITLES: Record<string, string> = {
  error: "error",
  "user-error": "",
  quit: "Quit",
  "void-variable": "Symbol's value as variable is void",
  "void-function": "Symbol's function definition is void",
  "invalid-function": "Invalid function",
  "wrong-type-argument": "Wrong type argument",
  "wrong-number-of-arguments": "Wrong number of arguments",
  "args-out-of-range": "Args out of range",
  "arith-error": "Arithmetic error",
  "end-of-file": "End of file during parsing",
  "invalid-read-syntax": "Invalid read syntax",
  "no-catch": "No catch for tag",
  "setting-constant": "Attempt to set a constant symbol",
  "excessive-lisp-nesting": "Lisp nesting exceeds the maximum depth",
};
