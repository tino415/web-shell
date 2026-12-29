import { backquoteForm } from "./backquote";
import { controlForms } from "./control";
import { functionForms } from "./functions";
import { nonlocalExitForms } from "./nonlocal-exits";
import type { SpecialFormDefinition } from "./special-form";
import { variableForms } from "./variables";

export const SPECIAL_FORMS: readonly SpecialFormDefinition[] = [
  ...functionForms,
  ...controlForms,
  ...variableForms,
  ...nonlocalExitForms,
  backquoteForm,
];
