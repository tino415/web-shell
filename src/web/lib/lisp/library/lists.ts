import { errorWithMessage } from "../errors";
import { arrayToList, Cons, isTruthy, type LispValue } from "../values";
import {
  builtinsIn,
  indexArgument,
  integerArgument,
  listArgument,
  numberArgument,
  properListItems,
  sameKindOfSequence,
  sequenceItems,
  stringArgument,
  symbolArgument,
} from "./arguments";
import { eq, equal } from "./equality";
import type { Builtin, LibraryHost } from "./host";

const define = builtinsIn("Lists");

export function listBuiltins(host: LibraryHost): Builtin[] {
  const call = (fn: LispValue, ...args: LispValue[]) => host.call(fn, args);
  const test = async (fn: LispValue, ...args: LispValue[]) => isTruthy(await call(fn, ...args));

  return [
    define("car", "list", "Return the first element of LIST.", (value) => car(value)),
    define("cdr", "list", "Return LIST without its first element.", (value) => cdr(value)),
    define(
      "cons",
      "car cdr",
      "Make a cons cell of CAR and CDR.",
      (head, tail) => new Cons(head, tail),
    ),
    define("list", "&rest objects", "Return a list of OBJECTS.", (...objects) =>
      arrayToList(objects),
    ),
    define(
      "append",
      "&rest sequences",
      "Join SEQUENCES into one list; the last one is shared, not copied.",
      (...sequences) => {
        if (sequences.length === 0) return null;
        const copied = sequences.slice(0, -1).flatMap(sequenceItems);
        return arrayToList(copied, sequences.at(-1) ?? null);
      },
    ),
    define(
      "reverse",
      "sequence",
      "Return SEQUENCE in reverse order, as a new sequence.",
      (sequence) => sameKindOfSequence(sequence, [...sequenceItems(sequence)].reverse()),
    ),
    define("nth", "n list", "Return the Nth element of LIST, counting from zero.", (n, list) =>
      car(nthcdr(integerArgument(n), list)),
    ),
    define("nthcdr", "n list", "Return LIST without its first N elements.", (n, list) =>
      nthcdr(integerArgument(n), list),
    ),
    define("elt", "sequence n", "Return the element of SEQUENCE at index N.", (sequence, n) => {
      if (sequence === null || sequence instanceof Cons)
        return car(nthcdr(integerArgument(n), sequence));
      const items = sequenceItems(sequence);
      return items[indexArgument(n, items.length, sequence)] ?? null;
    }),
    define(
      "length",
      "sequence",
      "Return the number of elements of a list, vector or string.",
      (sequence) => sequenceItems(sequence).length,
    ),
    define(
      "last",
      "list &optional n",
      "Return the last N cons cells of LIST, by default the last one.",
      (list, n = null) => {
        const count = n === null ? 1 : integerArgument(n);
        return nthcdr(Math.max(0, properListItems(list).length - count), list);
      },
    ),
    define(
      "butlast",
      "list &optional n",
      "Return a copy of LIST without its last N elements, by default one.",
      (list, n = null) => {
        const items = properListItems(list);
        return arrayToList(
          items.slice(0, Math.max(0, items.length - (n === null ? 1 : integerArgument(n)))),
        );
      },
    ),
    define(
      "member",
      "element list",
      "Return the tail of LIST starting at the first element equal to ELEMENT.",
      (element, list) => tailWhere(list, (item) => equal(item, element)),
    ),
    define(
      "memq",
      "element list",
      "Return the tail of LIST starting at the first element eq to ELEMENT.",
      (element, list) => tailWhere(list, (item) => eq(item, element)),
    ),
    define(
      "assoc",
      "key alist",
      "Return the first pair of ALIST whose car is equal to KEY.",
      (key, alist) => pairWhere(alist, (candidate) => equal(candidate, key)),
    ),
    define(
      "assq",
      "key alist",
      "Return the first pair of ALIST whose car is eq to KEY.",
      (key, alist) => pairWhere(alist, (candidate) => eq(candidate, key)),
    ),
    define(
      "alist-get",
      "key alist &optional default remove testfn",
      "Return the value of KEY in ALIST, compared with eq or TESTFN; DEFAULT when absent.",
      async (key, alist, fallback = null, _remove = null, testfn = null) => {
        for (const pair of properListItems(alist)) {
          if (!(pair instanceof Cons)) continue;
          const matches = testfn === null ? eq(pair.car, key) : await test(testfn, key, pair.car);
          if (matches) return pair.cdr;
        }
        return fallback;
      },
    ),
    define(
      "plist-get",
      "plist property",
      "Return the value after PROPERTY (compared with eq) in PLIST.",
      (plist, property) => car(cdr(propertyCell(plist, property))),
    ),
    define(
      "plist-put",
      "plist property value",
      "Set PROPERTY to VALUE in PLIST, changing it in place or adding at the end; return the plist.",
      (plist, property, value) => {
        const cell = propertyCell(plist, property);
        if (cell instanceof Cons && cell.cdr instanceof Cons) {
          cell.cdr.car = value;
          return plist;
        }
        const addition = arrayToList([property, value]);
        const last = nthcdr(Math.max(0, properListItems(plist).length - 1), plist);
        if (!(last instanceof Cons)) return addition;
        last.cdr = addition;
        return plist;
      },
    ),
    define(
      "mapcar",
      "function sequence",
      "Return the list of FUNCTION applied to each element of SEQUENCE.",
      async (fn, sequence) =>
        arrayToList(await mapItems(sequenceItems(sequence), (item) => call(fn, item))),
    ),
    define(
      "mapc",
      "function sequence",
      "Call FUNCTION on each element of SEQUENCE for its effect; return SEQUENCE.",
      async (fn, sequence) => {
        await mapItems(sequenceItems(sequence), (item) => call(fn, item));
        return sequence;
      },
    ),
    define(
      "mapconcat",
      "function sequence &optional separator",
      "Apply FUNCTION to each element of SEQUENCE and join the resulting strings with SEPARATOR.",
      async (fn, sequence, separator = null) => {
        const parts = await mapItems(sequenceItems(sequence), (item) => call(fn, item));
        return parts.map(stringArgument).join(separator === null ? "" : stringArgument(separator));
      },
    ),
    define(
      "seq-filter",
      "predicate sequence",
      "Return the list of elements of SEQUENCE for which PREDICATE is non-nil.",
      async (predicate, sequence) =>
        arrayToList(await filterItems(sequenceItems(sequence), (item) => test(predicate, item))),
    ),
    define(
      "seq-remove",
      "predicate sequence",
      "Return the list of elements of SEQUENCE for which PREDICATE is nil.",
      async (predicate, sequence) =>
        arrayToList(
          await filterItems(
            sequenceItems(sequence),
            async (item) => !(await test(predicate, item)),
          ),
        ),
    ),
    define(
      "seq-reduce",
      "function sequence initial-value",
      "Combine the elements of SEQUENCE with FUNCTION, starting from INITIAL-VALUE.",
      async (fn, sequence, initial) => {
        let accumulator = initial ?? null;
        for (const item of sequenceItems(sequence)) accumulator = await call(fn, accumulator, item);
        return accumulator;
      },
    ),
    define(
      "seq-find",
      "predicate sequence &optional default",
      "Return the first element of SEQUENCE for which PREDICATE is non-nil, else DEFAULT.",
      async (predicate, sequence, fallback = null) => {
        for (const item of sequenceItems(sequence)) if (await test(predicate, item)) return item;
        return fallback;
      },
    ),
    define(
      "seq-uniq",
      "sequence &optional testfn",
      "Return the list of elements of SEQUENCE without duplicates, compared with equal or TESTFN.",
      async (sequence, testfn = null) => {
        const unique: LispValue[] = [];
        for (const item of sequenceItems(sequence)) {
          const seen = await someItem(unique, (kept) =>
            testfn === null ? equal(kept, item) : test(testfn, kept, item),
          );
          if (!seen) unique.push(item);
        }
        return arrayToList(unique);
      },
    ),
    define("seq-take", "sequence n", "Return the first N elements of SEQUENCE.", (sequence, n) =>
      sameKindOfSequence(
        sequence,
        sequenceItems(sequence).slice(0, Math.max(0, integerArgument(n))),
      ),
    ),
    define(
      "seq-drop",
      "sequence n",
      "Return SEQUENCE without its first N elements.",
      (sequence, n) =>
        sameKindOfSequence(
          sequence,
          sequenceItems(sequence).slice(Math.max(0, integerArgument(n))),
        ),
    ),
    define(
      "sort",
      "sequence predicate",
      "Return a sorted copy of SEQUENCE; PREDICATE says whether its first argument goes before its second.",
      async (sequence, predicate) =>
        sameKindOfSequence(
          sequence,
          await mergeSort(sequenceItems(sequence), (a, b) => test(predicate, a, b)),
        ),
    ),
    define(
      "delete",
      "element sequence",
      "Return SEQUENCE without the elements equal to ELEMENT.",
      (element, sequence) => without(sequence, (item) => equal(item, element)),
    ),
    define(
      "remove",
      "element sequence",
      "Return SEQUENCE without the elements equal to ELEMENT.",
      (element, sequence) => without(sequence, (item) => equal(item, element)),
    ),
    define(
      "delq",
      "element list",
      "Return LIST without the elements eq to ELEMENT.",
      (element, list) => without(list, (item) => eq(item, element)),
    ),
    define(
      "add-to-list",
      "symbol element &optional append",
      "Add ELEMENT to the list in the variable SYMBOL unless an equal one is there, at the end if APPEND.",
      (symbol, element, append = null) => {
        const variable = symbolArgument(symbol);
        const items = properListItems(host.variableValue(variable));
        if (items.some((item) => equal(item, element))) return arrayToList(items);
        const value = arrayToList(append === null ? [element, ...items] : [...items, element]);
        host.assign(variable, value);
        return value;
      },
    ),
    define("cadr", "list", "Return the second element of LIST.", (list) => car(cdr(list))),
    define("cddr", "list", "Return LIST without its first two elements.", (list) => cdr(cdr(list))),
    define("caar", "list", "Return the car of the first element of LIST.", (list) =>
      car(car(list)),
    ),
    define(
      "number-sequence",
      "from &optional to step",
      "Return the list of numbers from FROM up to TO, STEP apart (default 1).",
      (from, to = null, step = null) => {
        const start = numberArgument(from);
        if (to === null) return arrayToList([start]);
        const end = numberArgument(to);
        const increment = step === null ? 1 : numberArgument(step);
        if (increment === 0) throw errorWithMessage("error", "The increment can not be zero");
        const numbers: number[] = [];
        for (let value = start; increment > 0 ? value <= end : value >= end; value += increment)
          numbers.push(value);
        return arrayToList(numbers);
      },
    ),
    define("vector", "&rest objects", "Return a vector of OBJECTS.", (...objects) => objects),
    define("vconcat", "&rest sequences", "Join SEQUENCES into one vector.", (...sequences) =>
      sequences.flatMap(sequenceItems),
    ),
  ];
}

function car(value: LispValue): LispValue {
  return listArgument(value)?.car ?? null;
}

function cdr(value: LispValue): LispValue {
  return listArgument(value)?.cdr ?? null;
}

function nthcdr(n: number, list: LispValue): LispValue {
  let rest = list;
  for (let index = 0; index < n && rest !== null; index++) rest = cdr(rest);
  return rest;
}

function tailWhere(list: LispValue, matches: (item: LispValue) => boolean): LispValue {
  for (let rest = listArgument(list); rest !== null; rest = listArgument(rest.cdr)) {
    if (matches(rest.car)) return rest;
  }
  return null;
}

function pairWhere(alist: LispValue, matches: (key: LispValue) => boolean): LispValue {
  return properListItems(alist).find((pair) => pair instanceof Cons && matches(pair.car)) ?? null;
}

function propertyCell(plist: LispValue, property: LispValue): LispValue {
  for (let rest = listArgument(plist); rest !== null; rest = listArgument(cdr(rest.cdr))) {
    if (eq(rest.car, property)) return rest;
  }
  return null;
}

function without(sequence: LispValue, matches: (item: LispValue) => boolean): LispValue {
  return sameKindOfSequence(
    sequence,
    sequenceItems(sequence).filter((item) => !matches(item)),
  );
}

async function mapItems(
  items: LispValue[],
  transform: (item: LispValue) => Promise<LispValue>,
): Promise<LispValue[]> {
  const results: LispValue[] = [];
  for (const item of items) results.push(await transform(item));
  return results;
}

async function filterItems(
  items: LispValue[],
  keep: (item: LispValue) => Promise<boolean>,
): Promise<LispValue[]> {
  const kept: LispValue[] = [];
  for (const item of items) if (await keep(item)) kept.push(item);
  return kept;
}

async function someItem(
  items: LispValue[],
  matches: (item: LispValue) => boolean | Promise<boolean>,
): Promise<boolean> {
  for (const item of items) if (await matches(item)) return true;
  return false;
}

async function mergeSort(
  items: LispValue[],
  before: (a: LispValue, b: LispValue) => Promise<boolean>,
): Promise<LispValue[]> {
  if (items.length <= 1) return items;
  const middle = Math.floor(items.length / 2);
  const left = await mergeSort(items.slice(0, middle), before);
  const right = await mergeSort(items.slice(middle), before);
  const merged: LispValue[] = [];
  while (left.length > 0 && right.length > 0) {
    const takeRight = await before(right[0] ?? null, left[0] ?? null);
    merged.push((takeRight ? right.shift() : left.shift()) ?? null);
  }
  return [...merged, ...left, ...right];
}
