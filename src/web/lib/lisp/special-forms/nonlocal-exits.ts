import { LispError } from "../contract";
import { conditionMatches } from "../errors";
import type { Evaluator } from "../evaluator";
import type { Scope } from "../scope";
import { Cons, intern, listToArray, LispSymbol, type LispValue } from "../values";
import { specialForm } from "./special-form";

const SUCCESS = intern(":success");

interface Handler {
  conditions: LispValue[];
  body: LispValue[];
}

export const nonlocalExitForms = [
  specialForm(
    "catch",
    "tag &rest body",
    "Evaluate BODY; a throw to TAG inside it ends the catch with the thrown value.",
    async (evaluator, [tag = null, ...body], scope) => {
      const evaluatedTag = await evaluator.evaluate(tag, scope);
      return evaluator.catchThrows(evaluatedTag, () => evaluator.evaluateBody(body, scope));
    },
  ),
  specialForm(
    "throw",
    "tag value",
    "Leave the innermost catch for TAG, which returns VALUE.",
    async (evaluator, [tag = null, value = null], scope) =>
      evaluator.throwTo(
        await evaluator.evaluate(tag, scope),
        await evaluator.evaluate(value, scope),
      ),
  ),
  specialForm(
    "condition-case",
    "variable bodyform &rest handlers",
    "Evaluate BODYFORM; on an error run the first (CONDITION BODY...) handler that matches, with VARIABLE bound to (CONDITION . DATA).",
    async (evaluator, [variable = null, bodyForm = null, ...handlerForms], scope) => {
      const handlers = handlerForms.map(parseHandler);
      let value: LispValue;
      try {
        value = await evaluator.evaluate(bodyForm, scope);
      } catch (error) {
        if (!(error instanceof LispError)) throw error;
        const handler = handlers.find((candidate) =>
          candidate.conditions.some((condition) => conditionMatches(condition, error.condition)),
        );
        if (!handler) throw error;
        const errorValue = new Cons(intern(error.condition), error.data);
        return runHandler(evaluator, variable, errorValue, handler, scope);
      }
      const onSuccess = handlers.find((handler) => handler.conditions.includes(SUCCESS));
      return onSuccess ? runHandler(evaluator, variable, value, onSuccess, scope) : value;
    },
  ),
  specialForm(
    "unwind-protect",
    "bodyform &rest unwindforms",
    "Evaluate BODYFORM, then UNWINDFORMS however BODYFORM ends.",
    async (evaluator, [bodyForm = null, ...unwindForms], scope) => {
      try {
        return await evaluator.evaluate(bodyForm, scope);
      } finally {
        await evaluator.evaluateBody(unwindForms, scope);
      }
    },
  ),
  specialForm(
    "ignore-errors",
    "&rest body",
    "Evaluate BODY and return nil instead of signalling an error.",
    async (evaluator, body, scope) => {
      try {
        return await evaluator.evaluateBody(body, scope);
      } catch (error) {
        if (error instanceof LispError && error.condition !== "quit") return null;
        throw error;
      }
    },
  ),
];

function parseHandler(form: LispValue): Handler {
  if (!(form instanceof Cons)) return { conditions: [form], body: [] };
  const conditions = form.car instanceof Cons ? listToArray(form.car) : [form.car];
  return { conditions, body: listToArray(form.cdr) };
}

function runHandler(
  evaluator: Evaluator,
  variable: LispValue,
  value: LispValue,
  handler: Handler,
  scope: Scope,
): Promise<LispValue> {
  const bindings = variable instanceof LispSymbol ? ([[variable, value]] as const) : [];
  return evaluator.withBindings(bindings, scope, (inner) =>
    evaluator.evaluateBody(handler.body, inner),
  );
}
