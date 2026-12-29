import type { LispSymbol, LispValue } from "./values";

export interface Binding {
  value: LispValue;
}

export type VariableBinding = readonly [LispSymbol, LispValue];

export class Scope {
  static readonly empty = new Scope(new Map());

  private constructor(
    private readonly bindings: ReadonlyMap<LispSymbol, Binding>,
    private readonly parent?: Scope,
  ) {}

  extend(bindings: readonly VariableBinding[]): Scope {
    return new Scope(new Map(bindings.map(([symbol, value]) => [symbol, { value }])), this);
  }

  lookup(symbol: LispSymbol): Binding | undefined {
    return this.bindings.get(symbol) ?? this.parent?.lookup(symbol);
  }
}
