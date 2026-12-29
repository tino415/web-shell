import { wrongNumberOfArguments, wrongType } from "../errors";
import type { Evaluator } from "../evaluator";
import type { Scope, VariableBinding } from "../scope";
import { Cons, listToArray, LispSymbol, type LispValue } from "../values";
import { specialForm } from "./special-form";

export const variableForms = [
  specialForm(
    "let",
    "bindings &rest body",
    "Bind each (VAR VALUE) of BINDINGS, all values evaluated first, then evaluate BODY.",
    async (evaluator, [bindings = null, ...body], scope) => {
      const evaluated: VariableBinding[] = [];
      for (const binding of listToArray(bindings)) {
        const { variable, valueForm } = bindingParts(binding);
        evaluated.push([variable, await evaluator.evaluate(valueForm, scope)]);
      }
      return evaluator.withBindings(evaluated, scope, (inner) =>
        evaluator.evaluateBody(body, inner),
      );
    },
  ),
  specialForm(
    "let*",
    "bindings &rest body",
    "Bind each (VAR VALUE) of BINDINGS in turn, each seeing the ones before, then evaluate BODY.",
    (evaluator, [bindings = null, ...body], scope) =>
      bindInTurn(evaluator, listToArray(bindings), scope, (inner) =>
        evaluator.evaluateBody(body, inner),
      ),
  ),
  specialForm(
    "setq",
    "&rest pairs",
    "Set each VARIABLE to the value of its VALUE form, in turn; return the last value.",
    async (evaluator, pairs, scope) => {
      if (pairs.length % 2 !== 0) throw wrongNumberOfArguments("setq", pairs.length);
      let value: LispValue = null;
      for (let index = 0; index < pairs.length; index += 2) {
        const variable = symbolArgument(pairs[index]);
        value = await evaluator.evaluate(pairs[index + 1] ?? null, scope);
        evaluator.assign(variable, value, scope);
      }
      return value;
    },
  ),
  specialForm(
    "push",
    "element place",
    "Add ELEMENT to the front of the list in the variable PLACE.",
    async (evaluator, [element = null, place = null], scope) => {
      const variable = symbolArgument(place);
      const value = new Cons(
        await evaluator.evaluate(element, scope),
        evaluator.variableValue(variable, scope),
      );
      evaluator.assign(variable, value, scope);
      return value;
    },
    "Lists",
  ),
  specialForm(
    "pop",
    "place",
    "Remove the first element of the list in the variable PLACE and return it.",
    async (evaluator, [place = null], scope) => {
      const variable = symbolArgument(place);
      const value = evaluator.variableValue(variable, scope);
      if (value === null) return null;
      if (!(value instanceof Cons)) throw wrongType("listp", value);
      evaluator.assign(variable, value.cdr, scope);
      return value.car;
    },
    "Lists",
  ),
  specialForm(
    "defvar",
    "symbol &optional value doc",
    "Declare SYMBOL a special variable with DOC, set to VALUE if it has no value yet.",
    async (evaluator, [symbol = null, valueForm = null, doc = null], scope, form) => {
      const variable = symbolArgument(symbol);
      evaluator.variables.declare(variable, {
        doc: docString(doc),
        definedAt: evaluator.locationOf(form),
      });
      if (!evaluator.variables.isBound(variable)) {
        evaluator.variables.setValue(variable, await evaluator.evaluate(valueForm, scope));
      }
      evaluator.definitionsChanged.emit();
      return variable;
    },
  ),
  specialForm(
    "defconst",
    "symbol value &optional doc",
    "Declare SYMBOL a special variable with DOC and set it to VALUE.",
    async (evaluator, [symbol = null, valueForm = null, doc = null], scope, form) => {
      const variable = symbolArgument(symbol);
      evaluator.variables.declare(variable, {
        doc: docString(doc),
        definedAt: evaluator.locationOf(form),
      });
      evaluator.variables.setValue(variable, await evaluator.evaluate(valueForm, scope));
      evaluator.definitionsChanged.emit();
      return variable;
    },
  ),
];

function bindInTurn(
  evaluator: Evaluator,
  bindings: LispValue[],
  scope: Scope,
  body: (scope: Scope) => Promise<LispValue>,
): Promise<LispValue> {
  const [first, ...rest] = bindings;
  if (first === undefined) return body(scope);
  const { variable, valueForm } = bindingParts(first);
  return evaluator
    .evaluate(valueForm, scope)
    .then((value) =>
      evaluator.withBindings([[variable, value]], scope, (inner) =>
        bindInTurn(evaluator, rest, inner, body),
      ),
    );
}

function bindingParts(binding: LispValue): { variable: LispSymbol; valueForm: LispValue } {
  if (binding instanceof LispSymbol) return { variable: binding, valueForm: null };
  const [variable = null, valueForm = null] = listToArray(binding);
  return { variable: symbolArgument(variable), valueForm };
}

export function symbolArgument(value: LispValue | undefined): LispSymbol {
  if (!(value instanceof LispSymbol)) throw wrongType("symbolp", value ?? null);
  return value;
}

function docString(value: LispValue): string {
  return typeof value === "string" ? value : "";
}
