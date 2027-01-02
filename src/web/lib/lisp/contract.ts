import type { SyntaxNode } from "./syntax";
import type { LispFunction, LispValue } from "./values";

export type ParameterKind =
  | "string"
  | "number"
  | "boolean"
  | "file"
  | "directory"
  | "buffer"
  | "command"
  | "function"
  | "variable"
  | "key"
  | "choice"
  | "expression";

export interface Parameter {
  name: string;
  kind: ParameterKind;
  prompt?: string;
  choices?: readonly string[];
  optional?: boolean;
  rest?: boolean;
  fromPrefix?: boolean;
}

export interface SourceLocation {
  origin: string;
  start: number;
  end: number;
}

export type FunctionKind = "function" | "command" | "macro" | "special-form";

export interface FunctionDescription {
  name: string;
  kind: FunctionKind;
  doc: string;
  parameters: readonly Parameter[];
  button?: string;
  category?: string;
  native: boolean;
  definedAt?: SourceLocation;
}

export interface VariableDescription {
  name: string;
  doc: string;
  value: LispValue;
  kind?: ParameterKind;
  choices?: readonly string[];
  definedAt?: SourceLocation;
}

export interface NativeFunction {
  name: string;
  doc: string;
  parameters: readonly Parameter[];
  interactive?: boolean;
  button?: string;
  category?: string;
  run: (...args: LispValue[]) => unknown;
}

export interface NativeVariable {
  name: string;
  doc: string;
  kind?: ParameterKind;
  choices?: readonly string[];
  value?: LispValue;
  get?: () => LispValue;
  set?: (value: LispValue) => void;
}

export interface TraceEvent {
  origin: string;
  node: SyntaxNode;
  value: LispValue;
}

export interface Interpreter {
  defineFunction(native: NativeFunction): void;
  defineVariable(variable: NativeVariable): void;
  acceptFormerName(former: string, current: string): void;

  isBound(name: string): boolean;
  variable(name: string): LispValue;
  setVariable(name: string, value: LispValue): void;

  functionNamed(name: string): LispFunction | undefined;
  describeFunction(name: string): FunctionDescription | undefined;
  describeFunctions(): FunctionDescription[];
  describeVariables(): VariableDescription[];

  evaluateSource(source: string, origin: string): Promise<LispValue>;
  call(callee: LispFunction | string, args: readonly LispValue[]): Promise<LispValue>;
  requestQuit(): void;
  waitOrQuit<T>(wait: Promise<T>): Promise<T>;

  onTrace(listener: (event: TraceEvent) => void): () => void;
  onDefinitionsChanged(listener: () => void): () => void;
}

export type Condition =
  | "error"
  | "user-error"
  | "quit"
  | "void-variable"
  | "void-function"
  | "wrong-type-argument"
  | "wrong-number-of-arguments"
  | "args-out-of-range"
  | "end-of-file"
  | "invalid-read-syntax"
  | "no-catch";

export class LispError extends Error {
  location?: SourceLocation;

  constructor(
    readonly condition: Condition | (string & {}),
    message: string,
    readonly data: LispValue = null,
  ) {
    super(message);
  }
}
