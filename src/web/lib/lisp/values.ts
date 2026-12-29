export class LispSymbol {
  private constructor(readonly name: string) {}

  private static readonly interned = new Map<string, LispSymbol>();

  static named(name: string): LispSymbol {
    let symbol = LispSymbol.interned.get(name);
    if (!symbol) {
      symbol = new LispSymbol(name);
      LispSymbol.interned.set(name, symbol);
    }
    return symbol;
  }

  get isKeyword(): boolean {
    return this.name.startsWith(":");
  }
}

export const intern = (name: string): LispSymbol => LispSymbol.named(name);

export class Cons {
  constructor(
    public car: LispValue,
    public cdr: LispValue,
  ) {}
}

export const nil = null;
export const t = true;

export type LispValue =
  null | true | number | string | LispSymbol | Cons | LispValue[] | LispFunction | HostObject;

export type HostObject = object;

export interface LispFunction {
  readonly lispFunction: true;
  readonly name: string;
}

export function isNil(value: unknown): value is null {
  return value === null;
}

export function isTruthy(value: LispValue): boolean {
  return value !== null;
}

export function isSymbol(value: unknown): value is LispSymbol {
  return value instanceof LispSymbol;
}

export function isCons(value: unknown): value is Cons {
  return value instanceof Cons;
}

export function isList(value: unknown): value is Cons | null {
  return value === null || value instanceof Cons;
}

export function isLispFunction(value: unknown): value is LispFunction {
  return typeof value === "object" && value !== null && "lispFunction" in value;
}

export function list(...items: LispValue[]): LispValue {
  return arrayToList(items);
}

export function arrayToList(items: readonly LispValue[], tail: LispValue = null): LispValue {
  let result = tail;
  for (let index = items.length - 1; index >= 0; index--) {
    result = new Cons(items[index] as LispValue, result);
  }
  return result;
}

export function listToArray(value: LispValue): LispValue[] {
  const items: LispValue[] = [];
  let rest = value;
  while (rest instanceof Cons) {
    items.push(rest.car);
    rest = rest.cdr;
  }
  return items;
}

export function fromHost(value: unknown): LispValue {
  if (value === undefined || value === null || value === false) return null;
  if (Array.isArray(value)) return arrayToList(value.map(fromHost));
  return value as LispValue;
}
