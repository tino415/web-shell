import { Closure, type ClosureDetails, type ClosureKind } from "../callables";
import { parseCommandParameters } from "../command-parameters";
import { wrongType } from "../errors";
import type { Evaluator } from "../evaluator";
import { describeLambdaList, parseLambdaList, type LambdaList } from "../lambda-list";
import type { Scope } from "../scope";
import { Cons, intern, LispSymbol, type LispValue } from "../values";
import { specialForm } from "./special-form";
import { symbolArgument } from "./variables";

const LAMBDA = intern("lambda");
const COMMAND_OPTIONS = new Set([":button", ":label", ":category"]);

export const functionForms = [
  specialForm(
    "quote",
    "form",
    "Return FORM without evaluating it.",
    async (_evaluator, [form = null]) => form,
  ),
  specialForm(
    "function",
    "form",
    "Return FORM as a function: a symbol as is, a lambda as a closure.",
    async (evaluator, [form = null], scope) =>
      isLambda(form) ? evaluator.evaluate(form, scope) : form,
  ),
  specialForm(
    "lambda",
    "parameters &rest body",
    "Make an anonymous function that closes over the variables around it.",
    async (_evaluator, [parameters = null, ...forms], scope) => {
      const { doc, body } = splitDocString(forms, false);
      const lambdaList = parseLambdaList(parameters);
      const details = { doc, parameters: describeLambdaList(lambdaList) };
      return new Closure("lambda", "function", lambdaList, body, scope, details);
    },
  ),
  specialForm(
    "defun",
    "name parameters &rest body",
    "Define NAME as a function of PARAMETERS, with an optional doc string before BODY.",
    async (evaluator, [name = null, parameters = null, ...forms], scope, form) =>
      defineClosure(evaluator, "function", name, parseLambdaList(parameters), forms, scope, form),
  ),
  specialForm(
    "defmacro",
    "name parameters &rest body",
    "Define NAME as a macro: BODY computes the form to evaluate from the unevaluated arguments.",
    async (evaluator, [name = null, parameters = null, ...forms], scope, form) =>
      defineClosure(evaluator, "macro", name, parseLambdaList(parameters), forms, scope, form),
  ),
  specialForm(
    "defcommand",
    "name parameters &rest body",
    "Define NAME as a command with prompted PARAMETERS, a doc string, :button and :category.",
    async (evaluator, [name = null, parameters = null, ...forms], scope, form) => {
      const { lambdaList, parameters: described } = parseCommandParameters(parameters);
      return defineClosure(evaluator, "command", name, lambdaList, forms, scope, form, described);
    },
  ),
];

function defineClosure(
  evaluator: Evaluator,
  kind: ClosureKind,
  name: LispValue,
  lambdaList: LambdaList,
  forms: LispValue[],
  scope: Scope,
  form: Cons,
  parameters = describeLambdaList(lambdaList),
): LispSymbol {
  const symbol = symbolArgument(name);
  const { doc, body: rest } = splitDocString(forms, kind === "command");
  const { options, body } =
    kind === "command" ? splitCommandOptions(rest) : { options: {}, body: rest };
  const details = { doc, parameters, ...options, definedAt: evaluator.locationOf(form) };
  evaluator.defineFunction(
    symbol,
    new Closure(symbol.name, kind, lambdaList, body, scope, details),
  );
  return symbol;
}

function splitDocString(
  forms: LispValue[],
  aloneIsADoc: boolean,
): { doc: string; body: LispValue[] } {
  const [first, ...rest] = forms;
  if (typeof first === "string" && (rest.length > 0 || aloneIsADoc))
    return { doc: first, body: rest };
  return { doc: "", body: forms };
}

type CommandOptions = Pick<ClosureDetails, "button" | "category">;

function splitCommandOptions(forms: LispValue[]): {
  options: CommandOptions;
  body: LispValue[];
} {
  const options: CommandOptions = {};
  let formerButton: string | undefined;
  let index = 0;
  for (;;) {
    const key = forms[index];
    if (!(key instanceof LispSymbol && COMMAND_OPTIONS.has(key.name)) || index + 1 >= forms.length)
      break;
    const value = forms[index + 1] ?? null;
    if (typeof value !== "string") throw wrongType("stringp", value);
    if (key.name === ":button") options.button = value;
    else if (key.name === ":label") formerButton = value;
    else options.category = value;
    index += 2;
  }
  const button = options.button ?? formerButton;
  return {
    options: button === undefined ? options : { ...options, button },
    body: forms.slice(index),
  };
}

function isLambda(form: LispValue): boolean {
  return form instanceof Cons && form.car === LAMBDA;
}
