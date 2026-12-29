import type { NativeFunction } from "../contract";
import type { LispSymbol, LispValue } from "../values";

export type LibraryCategory = "Lists" | "Strings" | "Numbers" | "Logic" | "Functions";

export interface Builtin extends NativeFunction {
  category: LibraryCategory;
}

export interface LibraryHost {
  call(fn: LispValue, args: readonly LispValue[]): Promise<LispValue>;
  isCallableValue(value: LispValue): boolean;
  isVariableBound(symbol: LispSymbol): boolean;
  isFunctionBound(symbol: LispSymbol): boolean;
  variableValue(symbol: LispSymbol): LispValue;
  assign(symbol: LispSymbol, value: LispValue): void;
}
