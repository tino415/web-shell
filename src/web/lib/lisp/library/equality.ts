import { Cons, type LispValue } from "../values";

export function eq(a: LispValue, b: LispValue): boolean {
  return a === b;
}

export function equal(a: LispValue, b: LispValue): boolean {
  if (a === b) return true;
  if (a instanceof Cons && b instanceof Cons) return equal(a.car, b.car) && equal(a.cdr, b.cdr);
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => equal(item, b[index] ?? null));
  }
  return false;
}
