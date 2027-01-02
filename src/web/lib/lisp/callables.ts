import type { FunctionDescription, NativeFunction, Parameter, SourceLocation } from "./contract";
import type { LambdaList } from "./lambda-list";
import type { Scope } from "./scope";
import type { SpecialFormDefinition } from "./special-forms/special-form";
import { fromHost, type LispFunction, type LispValue } from "./values";

export type Callable = Closure | NativeProcedure | SpecialForm;

export type ClosureKind = "function" | "command" | "macro";

export interface ClosureDetails {
  doc: string;
  parameters: readonly Parameter[];
  button?: string;
  category?: string;
  definedAt?: SourceLocation;
}

export class Closure implements LispFunction {
  readonly lispFunction = true;

  constructor(
    readonly name: string,
    readonly kind: ClosureKind,
    readonly lambdaList: LambdaList,
    readonly body: readonly LispValue[],
    readonly scope: Scope,
    readonly details: ClosureDetails,
  ) {}

  describe(): FunctionDescription {
    return { name: this.name, kind: this.kind, native: false, ...this.details };
  }
}

export type ResultConversion = "host" | "builtin";

export class NativeProcedure implements LispFunction {
  readonly lispFunction = true;

  constructor(
    readonly native: NativeFunction,
    private readonly conversion: ResultConversion,
  ) {}

  get name(): string {
    return this.native.name;
  }

  toLispValue(result: unknown): LispValue {
    if (this.conversion === "host") return fromHost(result);
    return result === undefined || result === false ? null : (result as LispValue);
  }

  describe(): FunctionDescription {
    const { name, doc, parameters, button, category, interactive } = this.native;
    return {
      name,
      kind: interactive ? "command" : "function",
      doc,
      parameters,
      button,
      category,
      native: true,
    };
  }
}

export class SpecialForm implements LispFunction {
  readonly lispFunction = true;

  constructor(readonly definition: SpecialFormDefinition) {}

  get name(): string {
    return this.definition.name;
  }

  describe(): FunctionDescription {
    const { name, doc, parameters, category } = this.definition;
    return { name, kind: "special-form", doc, parameters, category, native: true };
  }
}

export function isCallable(value: unknown): value is Callable {
  return (
    value instanceof Closure || value instanceof NativeProcedure || value instanceof SpecialForm
  );
}
