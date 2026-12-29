import type { Evaluator } from "../evaluator";
import type { Scope } from "../scope";
import { arrayToList, Cons, intern, list, listToArray, type LispValue } from "../values";
import { specialForm } from "./special-form";

const BACKQUOTE = intern("`");
const UNQUOTE = intern(",");
const SPLICE = intern(",@");

export const backquoteForm = specialForm(
  "`",
  "template",
  "Return TEMPLATE unevaluated except for the forms after , and the lists spliced in after ,@.",
  (evaluator, [template = null], scope) => new Template(evaluator, scope).expand(template, 1),
);

class Template {
  constructor(
    private readonly evaluator: Evaluator,
    private readonly scope: Scope,
  ) {}

  async expand(template: LispValue, level: number): Promise<LispValue> {
    if (Array.isArray(template)) return this.expandItems(template, level);
    if (!(template instanceof Cons)) return template;
    if (template.car === UNQUOTE) return this.expandUnquote(template, level);
    if (template.car === BACKQUOTE)
      return list(BACKQUOTE, await this.expand(secondOf(template), level + 1));
    return this.expandList(template, level);
  }

  private async expandUnquote(template: Cons, level: number): Promise<LispValue> {
    if (level === 1) return this.evaluator.evaluate(secondOf(template), this.scope);
    return list(UNQUOTE, await this.expand(secondOf(template), level - 1));
  }

  private async expandList(template: Cons, level: number): Promise<LispValue> {
    const items: LispValue[] = [];
    let rest: LispValue = template;
    while (rest instanceof Cons && rest.car !== UNQUOTE) {
      items.push(...(await this.expandItem(rest.car, level)));
      rest = rest.cdr;
    }
    return arrayToList(items, await this.expand(rest, level));
  }

  private async expandItems(template: LispValue[], level: number): Promise<LispValue[]> {
    const items: LispValue[] = [];
    for (const item of template) items.push(...(await this.expandItem(item, level)));
    return items;
  }

  private async expandItem(item: LispValue, level: number): Promise<LispValue[]> {
    if (level === 1 && item instanceof Cons && item.car === SPLICE) {
      const spliced = await this.evaluator.evaluate(secondOf(item), this.scope);
      return Array.isArray(spliced) ? spliced : listToArray(spliced);
    }
    return [await this.expand(item, level)];
  }
}

function secondOf(form: Cons): LispValue {
  return form.cdr instanceof Cons ? form.cdr.car : null;
}
