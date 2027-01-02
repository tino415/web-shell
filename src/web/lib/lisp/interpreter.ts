import type {
  FunctionDescription,
  Interpreter,
  NativeFunction,
  NativeVariable,
  TraceEvent,
  VariableDescription,
} from "./contract";
import { LispError } from "./contract";
import { Evaluator } from "./evaluator";
import { formFromNode, locationOfNode } from "./forms";
import { coreLibrary } from "./library";
import { EndOfInputError, readSource } from "./reader";
import { Scope } from "./scope";
import { SPECIAL_FORMS } from "./special-forms";
import { ReadError, type SyntaxTree } from "./syntax";
import { intern, list, type LispFunction, type LispValue } from "./values";

export function createInterpreter(): Interpreter {
  return new LispInterpreter();
}

class LispInterpreter implements Interpreter {
  private readonly evaluator = new Evaluator();

  constructor() {
    for (const definition of SPECIAL_FORMS) this.evaluator.defineSpecialForm(definition);
    for (const builtin of coreLibrary(this.evaluator))
      this.evaluator.defineNative(builtin, "builtin");
  }

  defineFunction(native: NativeFunction): void {
    this.evaluator.defineNative(native, "host");
    this.evaluator.definitionsChanged.emit();
  }

  defineVariable(variable: NativeVariable): void {
    this.evaluator.variables.declareNative(variable);
    this.evaluator.definitionsChanged.emit();
  }

  acceptFormerName(former: string, current: string): void {
    this.evaluator.acceptFormerName(intern(former), intern(current));
  }

  isBound(name: string): boolean {
    return this.evaluator.variables.isBound(intern(name));
  }

  variable(name: string): LispValue {
    return this.evaluator.variables.value(intern(name));
  }

  setVariable(name: string, value: LispValue): void {
    this.evaluator.variables.setValue(intern(name), value);
  }

  functionNamed(name: string): LispFunction | undefined {
    return this.evaluator.functionOf(intern(name));
  }

  describeFunction(name: string): FunctionDescription | undefined {
    return this.evaluator.functionOf(intern(name))?.describe();
  }

  describeFunctions(): FunctionDescription[] {
    return this.evaluator.describeFunctions();
  }

  describeVariables(): VariableDescription[] {
    return this.evaluator.variables.describe();
  }

  evaluateSource(source: string, origin: string): Promise<LispValue> {
    return this.evaluator.run(async () => {
      let value: LispValue = null;
      for (const node of readForOrigin(source, origin).forms) {
        const form = formFromNode(node, origin, this.evaluator.sourceMap);
        try {
          value = await this.evaluator.evaluate(form, Scope.empty);
        } catch (error) {
          if (error instanceof LispError) error.location ??= locationOfNode(origin, node);
          throw error;
        }
      }
      return value;
    });
  }

  call(callee: LispFunction | string, args: readonly LispValue[]): Promise<LispValue> {
    const designator = typeof callee === "string" ? intern(callee) : callee;
    return this.evaluator.run(() => this.evaluator.call(designator, args));
  }

  requestQuit(): void {
    this.evaluator.requestQuit();
  }

  waitOrQuit<T>(wait: Promise<T>): Promise<T> {
    return this.evaluator.waitOrQuit(wait);
  }

  onTrace(listener: (event: TraceEvent) => void): () => void {
    return this.evaluator.traces.add(listener);
  }

  onDefinitionsChanged(listener: () => void): () => void {
    return this.evaluator.definitionsChanged.add(listener);
  }
}

function readForOrigin(source: string, origin: string): SyntaxTree {
  try {
    return readSource(source);
  } catch (error) {
    if (!(error instanceof ReadError)) throw error;
    const condition = error instanceof EndOfInputError ? "end-of-file" : "invalid-read-syntax";
    const lispError = new LispError(condition, error.message, list(error.message));
    lispError.location = { origin, start: error.position, end: error.position + 1 };
    throw lispError;
  }
}
