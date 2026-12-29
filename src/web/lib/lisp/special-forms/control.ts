import { wrongType } from "../errors";
import type { Evaluator } from "../evaluator";
import type { Scope } from "../scope";
import { isTruthy, listToArray, LispSymbol, type LispValue } from "../values";
import { specialForm } from "./special-form";

export const controlForms = [
  specialForm(
    "if",
    "condition then &rest else",
    "Evaluate THEN if CONDITION is non-nil, else the ELSE forms.",
    async (evaluator, [condition = null, then = null, ...otherwise], scope) =>
      isTruthy(await evaluator.evaluate(condition, scope))
        ? evaluator.evaluate(then, scope)
        : evaluator.evaluateBody(otherwise, scope),
  ),
  specialForm(
    "when",
    "condition &rest body",
    "Evaluate BODY if CONDITION is non-nil.",
    async (evaluator, [condition = null, ...body], scope) =>
      isTruthy(await evaluator.evaluate(condition, scope))
        ? evaluator.evaluateBody(body, scope)
        : null,
  ),
  specialForm(
    "unless",
    "condition &rest body",
    "Evaluate BODY if CONDITION is nil.",
    async (evaluator, [condition = null, ...body], scope) =>
      isTruthy(await evaluator.evaluate(condition, scope))
        ? null
        : evaluator.evaluateBody(body, scope),
  ),
  specialForm(
    "cond",
    "&rest clauses",
    "Run the body of the first clause (TEST BODY...) whose TEST is non-nil.",
    async (evaluator, clauses, scope) => {
      for (const clause of clauses) {
        const [test = null, ...body] = listToArray(clause);
        const value = await evaluator.evaluate(test, scope);
        if (isTruthy(value)) return body.length > 0 ? evaluator.evaluateBody(body, scope) : value;
      }
      return null;
    },
  ),
  specialForm(
    "and",
    "&rest conditions",
    "Return nil at the first nil CONDITION, else the value of the last.",
    async (evaluator, conditions, scope) => {
      let value: LispValue = true;
      for (const condition of conditions) {
        value = await evaluator.evaluate(condition, scope);
        if (!isTruthy(value)) return null;
      }
      return value;
    },
  ),
  specialForm(
    "or",
    "&rest conditions",
    "Return the value of the first non-nil CONDITION, else nil.",
    async (evaluator, conditions, scope) => {
      for (const condition of conditions) {
        const value = await evaluator.evaluate(condition, scope);
        if (isTruthy(value)) return value;
      }
      return null;
    },
  ),
  specialForm(
    "progn",
    "&rest body",
    "Evaluate BODY and return the value of its last form.",
    (evaluator, body, scope) => evaluator.evaluateBody(body, scope),
  ),
  specialForm(
    "prog1",
    "first &rest body",
    "Evaluate FIRST, then BODY, and return the value of FIRST.",
    async (evaluator, [first = null, ...body], scope) => {
      const value = await evaluator.evaluate(first, scope);
      await evaluator.evaluateBody(body, scope);
      return value;
    },
  ),
  specialForm(
    "while",
    "condition &rest body",
    "Evaluate BODY again and again while CONDITION is non-nil.",
    async (evaluator, [condition = null, ...body], scope) => {
      while (isTruthy(await evaluator.evaluate(condition, scope)))
        await evaluator.evaluateBody(body, scope);
      return null;
    },
  ),
  specialForm(
    "dolist",
    "spec &rest body",
    "Evaluate BODY with VAR bound to each item of LIST in turn; SPEC is (VAR LIST [RESULT]).",
    async (evaluator, [spec = null, ...body], scope) => {
      const { variable, source, result } = loopSpec(spec);
      const items = listToArray(await evaluator.evaluate(source, scope));
      for (const item of items) await runWith(evaluator, variable, item, body, scope);
      return runWith(evaluator, variable, null, [result], scope);
    },
  ),
  specialForm(
    "dotimes",
    "spec &rest body",
    "Evaluate BODY with VAR bound to 0, 1, ... COUNT - 1; SPEC is (VAR COUNT [RESULT]).",
    async (evaluator, [spec = null, ...body], scope) => {
      const { variable, source, result } = loopSpec(spec);
      const count = await evaluator.evaluate(source, scope);
      if (typeof count !== "number") throw wrongType("numberp", count);
      for (let index = 0; index < count; index++)
        await runWith(evaluator, variable, index, body, scope);
      return runWith(evaluator, variable, count, [result], scope);
    },
  ),
];

function loopSpec(spec: LispValue): { variable: LispSymbol; source: LispValue; result: LispValue } {
  const [variable, source = null, result = null] = listToArray(spec);
  if (!(variable instanceof LispSymbol)) throw wrongType("symbolp", variable ?? null);
  return { variable, source, result };
}

function runWith(
  evaluator: Evaluator,
  variable: LispSymbol,
  value: LispValue,
  body: LispValue[],
  scope: Scope,
): Promise<LispValue> {
  return evaluator.withBindings([[variable, value]], scope, (inner) =>
    evaluator.evaluateBody(body, inner),
  );
}
