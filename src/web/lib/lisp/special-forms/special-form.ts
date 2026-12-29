import type { Parameter } from "../contract";
import type { Evaluator } from "../evaluator";
import { parametersFrom } from "../parameters";
import type { Scope } from "../scope";
import type { Cons, LispValue } from "../values";

export interface SpecialFormDefinition {
  name: string;
  doc: string;
  parameters: readonly Parameter[];
  category?: string;
  evaluate: SpecialFormEvaluation;
}

export type SpecialFormEvaluation = (
  evaluator: Evaluator,
  args: LispValue[],
  scope: Scope,
  form: Cons,
) => Promise<LispValue>;

export function specialForm(
  name: string,
  signature: string,
  doc: string,
  evaluate: SpecialFormEvaluation,
  category?: string,
): SpecialFormDefinition {
  return { name, doc, parameters: parametersFrom(signature), category, evaluate };
}
