import type { SourceLocation } from "./contract";
import type { SyntaxNode } from "./syntax";
import { PREFIX_SYMBOL } from "./tokens";
import { arrayToList, Cons, intern, list, type LispValue } from "./values";

export interface FormOrigin {
  origin: string;
  node: SyntaxNode;
}

export class SourceMap {
  private readonly origins = new WeakMap<Cons, FormOrigin>();

  record(form: LispValue, origin: FormOrigin): void {
    if (form instanceof Cons) this.origins.set(form, origin);
  }

  originOf(form: Cons): FormOrigin | undefined {
    return this.origins.get(form);
  }

  locationOf(form: Cons): SourceLocation | undefined {
    const found = this.origins.get(form);
    return found && locationOfNode(found.origin, found.node);
  }
}

export function locationOfNode(origin: string, node: SyntaxNode): SourceLocation {
  return { origin, start: node.start, end: node.end };
}

export function formFromNode(node: SyntaxNode, origin: string, sourceMap: SourceMap): LispValue {
  const convert = (child: SyntaxNode) => formFromNode(child, origin, sourceMap);
  switch (node.kind) {
    case "symbol":
      return symbolValue(node.name);
    case "string":
    case "number":
      return node.value;
    case "vector":
      return node.children.map(convert);
    case "list": {
      const tail = node.dottedTail ? convert(node.dottedTail) : null;
      const form = arrayToList(node.children.map(convert), tail);
      sourceMap.record(form, { origin, node });
      return form;
    }
    case "prefix": {
      const form = list(intern(PREFIX_SYMBOL[node.prefix]), convert(node.target));
      sourceMap.record(form, { origin, node });
      return form;
    }
  }
}

export function symbolValue(name: string): LispValue {
  if (name === "nil") return null;
  if (name === "t") return true;
  return intern(name);
}
