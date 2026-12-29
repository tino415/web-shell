import { signal } from "../errors";
import { displayValue } from "../printer";
import type { LispValue } from "../values";
import { builtinsIn, integerArgument, numberArgument, stringArgument } from "./arguments";

const define = builtinsIn("Numbers");

export const numberBuiltins = [
  define("+", "&rest numbers", "Return the sum of NUMBERS.", (...args) =>
    numbers(args).reduce((sum, value) => sum + value, 0),
  ),
  define(
    "-",
    "&rest numbers",
    "Negate one number, or subtract the other NUMBERS from the first.",
    (...args) => {
      const [first = 0, ...rest] = numbers(args);
      return rest.length === 0
        ? -first
        : rest.reduce((difference, value) => difference - value, first);
    },
  ),
  define("*", "&rest numbers", "Return the product of NUMBERS.", (...args) =>
    numbers(args).reduce((product, value) => product * value, 1),
  ),
  define(
    "/",
    "number &rest divisors",
    "Divide NUMBER by each of DIVISORS; when all are integers the result is truncated to an integer.",
    (...args) => {
      const [first = 0, ...divisors] = numbers(args);
      if (divisors.length === 0) return divide(1, first, args);
      return divisors.reduce((quotient, divisor) => divide(quotient, divisor, args), first);
    },
  ),
  define(
    "%",
    "x y",
    "Return the remainder of integer X divided by Y, with the sign of X.",
    (x, y) => integerArgument(x) % nonZero(integerArgument(y)),
  ),
  define("mod", "x y", "Return X modulo Y, with the sign of Y.", (x, y) => {
    const divisor = nonZero(numberArgument(y));
    const remainder = numberArgument(x) % divisor;
    return remainder !== 0 && remainder < 0 !== divisor < 0 ? remainder + divisor : remainder;
  }),
  define("1+", "number", "Return NUMBER plus one.", (value) => numberArgument(value) + 1),
  define("1-", "number", "Return NUMBER minus one.", (value) => numberArgument(value) - 1),
  define("=", "number &rest numbers", "Return t if all NUMBERS are equal.", (...args) =>
    inOrder(args, (a, b) => a === b),
  ),
  define("<", "number &rest numbers", "Return t if each number is less than the next.", (...args) =>
    inOrder(args, (a, b) => a < b),
  ),
  define(
    ">",
    "number &rest numbers",
    "Return t if each number is greater than the next.",
    (...args) => inOrder(args, (a, b) => a > b),
  ),
  define("<=", "number &rest numbers", "Return t if each number is at most the next.", (...args) =>
    inOrder(args, (a, b) => a <= b),
  ),
  define(">=", "number &rest numbers", "Return t if each number is at least the next.", (...args) =>
    inOrder(args, (a, b) => a >= b),
  ),
  define(
    "/=",
    "a b",
    "Return t if A and B are different numbers.",
    (a, b) => numberArgument(a) !== numberArgument(b),
  ),
  define("min", "number &rest numbers", "Return the smallest of the numbers.", (...args) =>
    Math.min(...numbers(args)),
  ),
  define("max", "number &rest numbers", "Return the largest of the numbers.", (...args) =>
    Math.max(...numbers(args)),
  ),
  define("abs", "number", "Return the absolute value of NUMBER.", (value) =>
    Math.abs(numberArgument(value)),
  ),
  define(
    "floor",
    "number &optional divisor",
    "Round NUMBER (divided by DIVISOR) down to an integer.",
    (value, divisor) => Math.floor(quotient(value, divisor)),
  ),
  define(
    "ceiling",
    "number &optional divisor",
    "Round NUMBER (divided by DIVISOR) up to an integer.",
    (value, divisor) => Math.ceil(quotient(value, divisor)),
  ),
  define(
    "round",
    "number &optional divisor",
    "Round NUMBER (divided by DIVISOR) to the nearest integer, halves to even.",
    (value, divisor) => roundHalfToEven(quotient(value, divisor)),
  ),
  define(
    "truncate",
    "number &optional divisor",
    "Round NUMBER (divided by DIVISOR) towards zero.",
    (value, divisor) => Math.trunc(quotient(value, divisor)),
  ),
  define("number-to-string", "number", "Return the printed text of NUMBER.", (value) =>
    displayValue(numberArgument(value)),
  ),
  define(
    "string-to-number",
    "string &optional base",
    "Read the number at the start of STRING, in BASE (default 10); 0 if there is none.",
    (text, base = null) => {
      const source = stringArgument(text).trim();
      const value = base === null ? parseFloat(source) : parseInt(source, integerArgument(base));
      return Number.isNaN(value) ? 0 : value;
    },
  ),
  define(
    "numberp",
    "object",
    "Return t if OBJECT is a number.",
    (value) => typeof value === "number",
  ),
  define("zerop", "number", "Return t if NUMBER is zero.", (value) => numberArgument(value) === 0),
];

function numbers(args: LispValue[]): number[] {
  return args.map(numberArgument);
}

function inOrder(args: LispValue[], holds: (a: number, b: number) => boolean): boolean {
  const values = numbers(args);
  return values.every((value, index) => index === 0 || holds(values[index - 1] as number, value));
}

function divide(dividend: number, divisor: number, args: LispValue[]): number {
  const integers = args.every((arg) => Number.isInteger(arg));
  if (integers) return Math.trunc(dividend / nonZero(divisor));
  return dividend / divisor;
}

function nonZero(divisor: number): number {
  if (divisor === 0) throw signal("arith-error");
  return divisor;
}

function quotient(value: LispValue, divisor: LispValue | undefined): number {
  const number = numberArgument(value);
  return divisor === undefined || divisor === null
    ? number
    : number / nonZero(numberArgument(divisor));
}

function roundHalfToEven(value: number): number {
  const floor = Math.floor(value);
  const fraction = value - floor;
  if (fraction !== 0.5) return Math.round(value);
  return floor % 2 === 0 ? floor : floor + 1;
}
