import type {
  NativeVariable,
  ParameterKind,
  SourceLocation,
  VariableDescription,
} from "./contract";
import { signal, voidVariable } from "./errors";
import type { VariableBinding } from "./scope";
import { intern, type LispSymbol, type LispValue } from "./values";

const UNBOUND = Symbol("unbound");

interface GlobalCell {
  value: LispValue | typeof UNBOUND;
  special: boolean;
  doc: string;
  kind?: ParameterKind;
  choices?: readonly string[];
  definedAt?: SourceLocation;
  computed?: NativeVariable;
}

export interface LispDeclaration {
  doc: string;
  definedAt?: SourceLocation;
}

export class VariableTable {
  private readonly cells = new Map<LispSymbol, GlobalCell>();

  isSpecial(symbol: LispSymbol): boolean {
    return this.cells.get(symbol)?.special ?? false;
  }

  isBound(symbol: LispSymbol): boolean {
    const cell = this.cells.get(symbol);
    return cell !== undefined && (cell.computed?.get !== undefined || cell.value !== UNBOUND);
  }

  value(symbol: LispSymbol): LispValue {
    const cell = this.cells.get(symbol);
    if (cell?.computed?.get) return cell.computed.get();
    if (cell === undefined || cell.value === UNBOUND) throw voidVariable(symbol);
    return cell.value;
  }

  setValue(symbol: LispSymbol, value: LispValue): void {
    if (symbol.isKeyword) throw signal("setting-constant", symbol);
    const cell = this.cellFor(symbol);
    const computed = cell.computed;
    if (computed?.get && !computed.set) throw signal("setting-constant", symbol);
    computed?.set?.(value);
    if (!computed?.get) cell.value = value;
  }

  declare(symbol: LispSymbol, declaration: LispDeclaration): void {
    const cell = this.cellFor(symbol);
    cell.special = true;
    cell.doc = declaration.doc || cell.doc;
    cell.definedAt = declaration.definedAt;
  }

  declareNative(variable: NativeVariable): void {
    const cell = this.cellFor(intern(variable.name));
    cell.special = true;
    cell.doc = variable.doc;
    cell.kind = variable.kind;
    cell.choices = variable.choices;
    cell.computed = variable.get || variable.set ? variable : undefined;
    if (!variable.get) cell.value = variable.value ?? null;
  }

  async withDynamicBindings<T>(
    bindings: readonly VariableBinding[],
    body: () => Promise<T>,
  ): Promise<T> {
    const saved = bindings.map(([symbol]) => [symbol, this.savedValue(symbol)] as const);
    try {
      for (const [symbol, value] of bindings) this.setValue(symbol, value);
      return await body();
    } finally {
      for (const [symbol, value] of saved.reverse()) this.restore(symbol, value);
    }
  }

  describe(): VariableDescription[] {
    return [...this.cells]
      .filter(([symbol]) => this.isBound(symbol))
      .map(([symbol, cell]) => ({
        name: symbol.name,
        doc: cell.doc,
        value: this.value(symbol),
        kind: cell.kind,
        choices: cell.choices,
        definedAt: cell.definedAt,
      }));
  }

  private savedValue(symbol: LispSymbol): LispValue | typeof UNBOUND {
    return this.isBound(symbol) ? this.value(symbol) : UNBOUND;
  }

  private restore(symbol: LispSymbol, value: LispValue | typeof UNBOUND): void {
    if (value === UNBOUND) this.cellFor(symbol).value = UNBOUND;
    else this.setValue(symbol, value);
  }

  private cellFor(symbol: LispSymbol): GlobalCell {
    let cell = this.cells.get(symbol);
    if (!cell) {
      cell = { value: UNBOUND, special: false, doc: "" };
      this.cells.set(symbol, cell);
    }
    return cell;
  }
}
