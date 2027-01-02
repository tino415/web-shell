import {
  Closure,
  isCallable,
  NativeProcedure,
  SpecialForm,
  type Callable,
  type ResultConversion,
} from "./callables";
import type { FunctionDescription, NativeFunction, SourceLocation, TraceEvent } from "./contract";
import { LispError } from "./contract";
import {
  asLispThrowable,
  invalidFunction,
  quit,
  signal,
  ThrowSignal,
  voidFunction,
} from "./errors";
import { SourceMap } from "./forms";
import { bindArguments } from "./lambda-list";
import type { LibraryHost } from "./library/host";
import { Listeners } from "./listeners";
import { checkArity } from "./parameters";
import { Scope, type VariableBinding } from "./scope";
import type { SpecialFormDefinition } from "./special-forms/special-form";
import { Cons, intern, list, listToArray, LispSymbol, type LispValue } from "./values";
import { VariableTable } from "./variables";

const MAX_NESTING = 1500;
const FORMS_BETWEEN_PAUSES = 2000;
const LAMBDA = intern("lambda");

export class Evaluator implements LibraryHost {
  readonly variables = new VariableTable();
  readonly sourceMap = new SourceMap();
  readonly traces = new Listeners<TraceEvent>();
  readonly definitionsChanged = new Listeners<void>();
  private readonly functions = new Map<LispSymbol, Callable>();
  private readonly natives = new Map<LispSymbol, NativeProcedure>();
  private readonly formerNames = new Map<LispSymbol, LispSymbol>();
  private readonly activeCatchTags: LispValue[] = [];
  private nesting = 0;
  private formsSincePause = 0;
  private runningEvaluations = 0;
  private quitRequested = false;
  private readonly waitsAQuitEnds = new Set<() => void>();

  async run<T>(task: () => Promise<T>): Promise<T> {
    this.runningEvaluations += 1;
    try {
      return await task();
    } finally {
      this.runningEvaluations -= 1;
      if (this.runningEvaluations === 0) this.quitRequested = false;
    }
  }

  requestQuit(): void {
    if (this.runningEvaluations === 0) return;
    if (this.waitsAQuitEnds.size === 0) this.quitRequested = true;
    for (const end of [...this.waitsAQuitEnds]) end();
  }

  waitOrQuit<T>(wait: Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const end = () => {
        this.waitsAQuitEnds.delete(end);
        reject(quit());
      };
      this.waitsAQuitEnds.add(end);
      wait.then(resolve, reject).finally(() => this.waitsAQuitEnds.delete(end));
    });
  }

  async evaluate(form: LispValue, scope: Scope): Promise<LispValue> {
    await this.checkpoint();
    if (form instanceof LispSymbol) return form.isKeyword ? form : this.variableValue(form, scope);
    if (form instanceof Cons) return this.evaluateListForm(form, scope);
    return form;
  }

  async evaluateBody(forms: readonly LispValue[], scope: Scope): Promise<LispValue> {
    let value: LispValue = null;
    for (const form of forms) value = await this.evaluate(form, scope);
    return value;
  }

  async call(designator: LispValue, args: readonly LispValue[]): Promise<LispValue> {
    return this.apply(await this.resolveCallable(designator), args);
  }

  async apply(callee: Callable, args: readonly LispValue[]): Promise<LispValue> {
    if (callee instanceof NativeProcedure) return this.applyNative(callee, args);
    if (callee instanceof Closure && callee.kind !== "macro")
      return this.applyClosure(callee, args);
    throw invalidFunction(intern(callee.name));
  }

  async withBindings<T>(
    bindings: readonly VariableBinding[],
    scope: Scope,
    body: (scope: Scope) => Promise<T>,
  ): Promise<T> {
    const lexical = bindings.filter(([symbol]) => !this.variables.isSpecial(symbol));
    const dynamic = bindings.filter(([symbol]) => this.variables.isSpecial(symbol));
    const inner = lexical.length > 0 ? scope.extend(lexical) : scope;
    return this.variables.withDynamicBindings(dynamic, () => body(inner));
  }

  variableValue(symbol: LispSymbol, scope: Scope = Scope.empty): LispValue {
    const binding = scope.lookup(symbol);
    return binding ? binding.value : this.variables.value(symbol);
  }

  assign(symbol: LispSymbol, value: LispValue, scope: Scope = Scope.empty): void {
    const binding = scope.lookup(symbol);
    if (binding) binding.value = value;
    else this.variables.setValue(symbol, value);
  }

  async catchThrows(tag: LispValue, body: () => Promise<LispValue>): Promise<LispValue> {
    this.activeCatchTags.push(tag);
    try {
      return await body();
    } catch (error) {
      if (error instanceof ThrowSignal && error.tag === tag) return error.value;
      throw error;
    } finally {
      this.activeCatchTags.splice(this.activeCatchTags.lastIndexOf(tag), 1);
    }
  }

  throwTo(tag: LispValue, value: LispValue): never {
    if (!this.activeCatchTags.includes(tag)) throw signal("no-catch", list(tag, value));
    throw new ThrowSignal(tag, value);
  }

  defineFunction(symbol: LispSymbol, callee: Callable): void {
    this.functions.set(symbol, callee);
    this.definitionsChanged.emit();
  }

  defineNative(native: NativeFunction, conversion: ResultConversion): void {
    const procedure = new NativeProcedure(native, conversion);
    this.functions.set(intern(native.name), procedure);
    this.natives.set(intern(native.name), procedure);
  }

  defineSpecialForm(definition: SpecialFormDefinition): void {
    this.functions.set(intern(definition.name), new SpecialForm(definition));
  }

  functionOf(symbol: LispSymbol): Callable | undefined {
    return this.functions.get(symbol) ?? this.nativeOnceNamed(symbol);
  }

  acceptFormerName(former: LispSymbol, current: LispSymbol): void {
    this.formerNames.set(former, current);
  }

  private nativeOnceNamed(former: LispSymbol): Callable | undefined {
    const current = this.formerNames.get(former);
    return current && this.natives.get(current);
  }

  describeFunctions(): FunctionDescription[] {
    return [...this.functions.values()]
      .map((callee) => callee.describe())
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  locationOf(form: Cons): SourceLocation | undefined {
    return this.sourceMap.locationOf(form);
  }

  isCallableValue(value: LispValue): boolean {
    if (value instanceof LispSymbol) value = this.functionOf(value) ?? null;
    if (value instanceof Closure) return value.kind !== "macro";
    return value instanceof NativeProcedure;
  }

  isVariableBound(symbol: LispSymbol): boolean {
    return this.variables.isBound(symbol);
  }

  isFunctionBound(symbol: LispSymbol): boolean {
    return this.functionOf(symbol) !== undefined;
  }

  private async evaluateListForm(form: Cons, scope: Scope): Promise<LispValue> {
    this.enterNesting();
    try {
      const value = await this.evaluateCall(form, scope);
      this.trace(form, value);
      return value;
    } catch (error) {
      throw this.located(asLispThrowable(error), form);
    } finally {
      this.nesting -= 1;
    }
  }

  private async evaluateCall(form: Cons, scope: Scope): Promise<LispValue> {
    const callee = await this.calleeAtHead(form.car, scope);
    const args = listToArray(form.cdr);
    if (callee instanceof SpecialForm) {
      checkArity(callee.name, callee.definition.parameters, args.length);
      return callee.definition.evaluate(this, args, scope, form);
    }
    if (callee instanceof Closure && callee.kind === "macro") {
      return this.evaluate(await this.applyClosure(callee, args), scope);
    }
    const values: LispValue[] = [];
    for (const arg of args) values.push(await this.evaluate(arg, scope));
    return this.apply(callee, values);
  }

  private async calleeAtHead(head: LispValue, scope: Scope): Promise<Callable> {
    if (head instanceof LispSymbol) {
      const callee = this.functionOf(head);
      if (!callee) throw voidFunction(head);
      return callee;
    }
    if (head instanceof Cons && head.car === LAMBDA)
      return this.evaluate(head, scope) as Promise<Closure>;
    throw invalidFunction(head);
  }

  private async resolveCallable(designator: LispValue): Promise<Callable> {
    if (isCallable(designator)) return designator;
    if (designator instanceof LispSymbol) {
      const callee = this.functionOf(designator);
      if (!callee) throw voidFunction(designator);
      return callee;
    }
    if (designator instanceof Cons && designator.car === LAMBDA) {
      return (await this.evaluate(designator, Scope.empty)) as Closure;
    }
    throw invalidFunction(designator);
  }

  private async applyNative(
    procedure: NativeProcedure,
    args: readonly LispValue[],
  ): Promise<LispValue> {
    checkArity(procedure.name, procedure.native.parameters, args.length);
    let result: unknown;
    try {
      result = await procedure.native.run(...args);
    } catch (error) {
      throw asLispThrowable(error);
    }
    return procedure.toLispValue(result);
  }

  private applyClosure(closure: Closure, args: readonly LispValue[]): Promise<LispValue> {
    const bindings = bindArguments(closure.name, closure.lambdaList, args);
    return this.withBindings(bindings, closure.scope, (scope) =>
      this.evaluateBody(closure.body, scope),
    );
  }

  private async checkpoint(): Promise<void> {
    this.formsSincePause += 1;
    if (this.formsSincePause >= FORMS_BETWEEN_PAUSES) {
      this.formsSincePause = 0;
      await giveTheEventLoopATurn();
    }
    if (this.quitRequested) {
      this.quitRequested = false;
      throw quit();
    }
  }

  private enterNesting(): void {
    if (this.nesting >= MAX_NESTING) throw signal("excessive-lisp-nesting", MAX_NESTING);
    this.nesting += 1;
  }

  private trace(form: Cons, value: LispValue): void {
    if (this.traces.isEmpty) return;
    const found = this.sourceMap.originOf(form);
    if (found) this.traces.emit({ origin: found.origin, node: found.node, value });
  }

  private located(error: LispError | ThrowSignal, form: Cons): LispError | ThrowSignal {
    if (error instanceof LispError && !error.location) error.location = this.locationOf(form);
    return error;
  }
}

function giveTheEventLoopATurn(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}
