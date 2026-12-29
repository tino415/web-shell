import { errorWithMessage, signal, wrongType } from "../errors";
import { isList, listToArray, type LispValue } from "../values";
import { builtinsIn, stringArgument, symbolArgument } from "./arguments";
import { formatString } from "./format";
import type { Builtin, LibraryHost } from "./host";

const define = builtinsIn("Functions");

export function functionBuiltins(host: LibraryHost): Builtin[] {
  return [
    define("funcall", "function &rest arguments", "Call FUNCTION with ARGUMENTS.", (fn, ...args) =>
      host.call(fn, args),
    ),
    define(
      "apply",
      "function &rest arguments",
      "Call FUNCTION with ARGUMENTS, the last of which is a list spread into separate arguments.",
      (fn, ...args) => host.call(fn, spreadLast(args)),
    ),
    define(
      "error",
      "template &rest objects",
      "Signal an error with the message made by format from TEMPLATE and OBJECTS.",
      (template, ...objects) => {
        throw errorWithMessage("error", formatString(stringArgument(template), objects));
      },
    ),
    define(
      "user-error",
      "template &rest objects",
      "Signal a user-error, a mistake of the user rather than of the program, with a formatted message.",
      (template, ...objects) => {
        throw errorWithMessage("user-error", formatString(stringArgument(template), objects));
      },
    ),
    define(
      "signal",
      "condition data",
      "Signal the error CONDITION, a symbol, with DATA.",
      (condition, data) => {
        throw signal(symbolArgument(condition).name, data);
      },
    ),
  ];
}

function spreadLast(args: LispValue[]): LispValue[] {
  const last = args.at(-1) ?? null;
  if (!isList(last)) throw wrongType("listp", last);
  return [...args.slice(0, -1), ...listToArray(last)];
}
