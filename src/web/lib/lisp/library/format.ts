import { errorWithMessage } from "../errors";
import { displayValue, printValue } from "../printer";
import type { LispValue } from "../values";
import { numberArgument } from "./arguments";

const DIRECTIVES: Record<string, (value: LispValue) => string> = {
  s: displayValue,
  S: printValue,
  d: (value) => String(Math.trunc(numberArgument(value))),
};

export function formatString(template: string, args: readonly LispValue[]): string {
  let next = 0;
  return template.replace(/%(.)?/g, (_match, directive: string | undefined) => {
    if (directive === "%") return "%";
    const render = directive === undefined ? undefined : DIRECTIVES[directive];
    if (!render) throw errorWithMessage("error", `Invalid format operation %${directive ?? ""}`);
    if (next >= args.length)
      throw errorWithMessage("error", "Not enough arguments for format string");
    return render(args[next++] ?? null);
  });
}
