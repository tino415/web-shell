import type {
  FunctionDescription,
  ListNode,
  Parameter,
  ParameterKind,
  SyntaxNode,
  SyntaxTree,
} from "../lisp";
import { shownNameOf } from "../lisp/shown-name";
import { definitionsOf, describeDefinition, isDefinitionForm } from "./definitions";
import type { Body, Diagram, Place, Section, Slot, SlotType, Step, StepType } from "./diagram";

export type Describe = (name: string) => FunctionDescription | undefined;

export function projectTree(tree: SyntaxTree, describe: Describe): Diagram {
  const definitionsByStart = new Map(
    definitionsOf(tree, () => []).map((definition) => [definition.start, definition]),
  );
  const local = new Map(
    [...definitionsByStart.values()].map((definition) => [
      definition.name.text,
      describeDefinition(definition),
    ]),
  );
  const projector = new Projector(tree.source, (name) => describe(name) ?? local.get(name));
  const definitions = definitionsOf(tree, (body) => projector.steps(body));
  const items: Diagram["items"] = tree.forms.map((form, index) => {
    const definition = definitions.find((candidate) => candidate.start === form.start);
    if (definition && isDefinitionForm(form)) return { type: "definition", definition };
    return { type: "step", step: projector.step(form, topLevelPlace(tree, index)) };
  });
  return { items, definitions };
}

function topLevelPlace(tree: SyntaxTree, index: number): Place {
  return { elements: tree.forms, index, first: 0, end: tree.forms.length };
}

const BLOCK_HEADS = new Set(["progn", "ignore-errors"]);
const BRANCH_HEADS = new Set(["if", "when", "unless", "cond"]);
const LOOP_HEADS = new Set(["while", "dolist", "dotimes"]);

class Projector {
  constructor(
    private readonly source: string,
    private readonly describe: Describe,
  ) {}

  steps(body: Omit<Body, "steps">): Step[] {
    const steps: Step[] = [];
    for (let index = body.first; index < body.end; index++) {
      const node = body.elements[index];
      if (node) steps.push(this.step(node, { ...body, index }));
    }
    return steps;
  }

  step(node: SyntaxNode, place: Place): Step {
    const head = headOf(node);
    if (node.kind !== "list" || head === undefined) return this.textStep(node, place, head ?? "");
    if (head === "let" || head === "let*") return this.letStep(node, place, head);
    if (BLOCK_HEADS.has(head)) return this.blockStep(node, place, head, [["", 1, undefined]]);
    if (head === "unwind-protect") {
      return this.blockStep(node, place, head, [
        ["protect", 1, 2],
        ["cleanup", 2, undefined],
      ]);
    }
    if (head === "condition-case") return this.conditionCaseStep(node, place);
    if (BRANCH_HEADS.has(head)) return this.branchStep(node, place, head);
    if (LOOP_HEADS.has(head)) return this.loopStep(node, place, head);
    if (head === "setq") return this.setStep(node, place);
    const description = this.describe(head);
    if (description?.kind === "special-form") return this.textStep(node, place, head);
    return this.callStep(node, place, head, description);
  }

  private callStep(
    node: ListNode,
    place: Place,
    head: string,
    description: FunctionDescription | undefined,
  ): Step {
    const slots = node.children
      .slice(1)
      .map((child, offset) => this.argument(node, offset + 1, description));
    const step = this.base(
      node,
      place,
      "call",
      head,
      description ? shownNameOf(description) : head,
    );
    return { ...step, description, slots };
  }

  private letStep(node: ListNode, place: Place, head: string): Step {
    const bindings = node.children[1];
    const slots =
      bindings?.kind === "list"
        ? bindings.children.map((binding, index) => this.bindingSlot(bindings, index, binding))
        : [];
    return {
      ...this.base(node, place, "block", head, head),
      slots,
      sections: [{ label: "", slots: [], body: this.body(node, 2) }],
    };
  }

  private bindingSlot(bindings: ListNode, index: number, binding: SyntaxNode): Slot {
    if (binding.kind === "list" && binding.children.length === 2) {
      return this.slot(binding, 1, nameOf(binding.children[0]));
    }
    return this.slot(bindings, index, "");
  }

  private blockStep(
    node: ListNode,
    place: Place,
    head: string,
    parts: [label: string, first: number, end: number | undefined][],
  ): Step {
    const sections = parts.map(([label, first, end]) => ({
      label,
      slots: [],
      body: this.body(node, first, end, end === undefined ? undefined : 1),
    }));
    return { ...this.base(node, place, "block", head, head), sections };
  }

  private conditionCaseStep(node: ListNode, place: Place): Step {
    const handlers: Section[] = [];
    node.children.forEach((handler, index) => {
      if (index < 3 || handler.kind !== "list") return;
      handlers.push({
        label: printLabel(handler.children[0]),
        slots: [],
        body: this.body(handler, 1),
      });
    });
    return {
      ...this.base(node, place, "block", "condition-case", "condition-case"),
      slots: node.children[1] ? [this.slot(node, 1, "error")] : [],
      sections: [{ label: "try", slots: [], body: this.body(node, 2, 3, 1) }, ...handlers],
    };
  }

  private branchStep(node: ListNode, place: Place, head: string): Step {
    const sections: Section[] = [];
    if (head === "cond") {
      node.children.forEach((clause, index) => {
        if (index === 0 || clause.kind !== "list" || clause.children.length === 0) return;
        sections.push({
          label: "case",
          slots: [this.slot(clause, 0, "condition")],
          body: this.body(clause, 1),
        });
      });
    } else if (head === "if") {
      sections.push(
        {
          label: "if",
          slots: this.slotsAt(node, [1], "condition"),
          body: this.body(node, 2, 3, 1),
        },
        { label: "otherwise", slots: [], body: this.body(node, 3) },
      );
    } else {
      sections.push({
        label: head,
        slots: this.slotsAt(node, [1], "condition"),
        body: this.body(node, 2),
      });
    }
    return { ...this.base(node, place, "branch", head, head), sections };
  }

  private loopStep(node: ListNode, place: Place, head: string): Step {
    const header = node.children[1];
    let slots: Slot[];
    if (head === "while") slots = this.slotsAt(node, [1], "while");
    else if (header?.kind === "list") {
      const labels = head === "dolist" ? ["each", "in", "result"] : ["each", "times", "result"];
      slots = header.children.map((_, index) => this.slot(header, index, labels[index] ?? ""));
    } else slots = [];
    return {
      ...this.base(node, place, "loop", head, head),
      slots,
      sections: [{ label: "", slots: [], body: this.body(node, 2) }],
    };
  }

  private setStep(node: ListNode, place: Place): Step {
    const slots: Slot[] = [];
    for (let index = 2; index < node.children.length; index += 2) {
      slots.push(this.slot(node, index, nameOf(node.children[index - 1])));
    }
    return { ...this.base(node, place, "set", "setq", "set"), slots };
  }

  private textStep(node: SyntaxNode, place: Place, head: string): Step {
    return this.base(node, place, "text", head, head || this.source.slice(node.start, node.end));
  }

  private base(node: SyntaxNode, place: Place, type: StepType, head: string, title: string): Step {
    return {
      type,
      head,
      title,
      text: this.source.slice(node.start, node.end),
      node,
      start: node.start,
      end: node.end,
      slots: [],
      sections: [],
      place,
    };
  }

  private body(container: ListNode, first: number, end?: number, limit?: number): Body {
    const bounds = {
      container,
      elements: container.children,
      first,
      end: Math.min(end ?? container.children.length, container.children.length),
    };
    if (limit === undefined) return { ...bounds, steps: this.steps(bounds) };
    return { ...bounds, steps: holdsOnlyNil(bounds) ? [] : this.steps(bounds), limit };
  }

  private slotsAt(list: ListNode, indexes: number[], label: string): Slot[] {
    return indexes
      .filter((index) => list.children[index])
      .map((index) => this.slot(list, index, label));
  }

  private argument(
    call: ListNode,
    index: number,
    description: FunctionDescription | undefined,
  ): Slot {
    const parameter = parameterAt(description, index - 1);
    const place = { elements: call.children, index, first: 1, end: call.children.length };
    return {
      ...this.slot(call, index, parameter?.name ?? "", place),
      ...(parameter ? { parameter } : {}),
    };
  }

  private slot(
    list: ListNode,
    index: number,
    label: string,
    place: Place = { elements: list.children, index, first: index, end: index + 1 },
  ): Slot {
    const node = list.children[index] as SyntaxNode;
    const type = slotType(node);
    return {
      text: this.source.slice(node.start, node.end),
      type,
      label,
      node,
      start: node.start,
      end: node.end,
      place,
      ...(type === "call" ? { call: this.step(node, place) } : {}),
    };
  }
}

export function holdsOnlyNil({ elements, first, end }: Omit<Body, "steps">): boolean {
  return end - first === 1 && nameOf(elements[first]) === "nil";
}

function headOf(node: SyntaxNode): string | undefined {
  if (node.kind !== "list") return undefined;
  const head = node.children[0];
  return head?.kind === "symbol" ? head.name : undefined;
}

function nameOf(node: SyntaxNode | undefined): string {
  return node?.kind === "symbol" ? node.name : "";
}

function printLabel(node: SyntaxNode | undefined): string {
  return node?.kind === "symbol" ? node.name : "handler";
}

function slotType(node: SyntaxNode): SlotType {
  switch (node.kind) {
    case "string":
    case "number":
    case "symbol":
      return node.kind;
    case "prefix":
      return node.prefix === "quote" || node.prefix === "function" ? "quoted" : "other";
    case "list":
      return headOf(node) === undefined ? "other" : "call";
    default:
      return "other";
  }
}

export function parameterAt(
  description: FunctionDescription | undefined,
  offset: number,
): Parameter | undefined {
  if (!description) return undefined;
  const positional = description.parameters.filter((parameter) => !parameter.rest);
  const rest = description.parameters.find((parameter) => parameter.rest);
  return positional[offset] ?? rest;
}

export function textKind(kind: ParameterKind): boolean {
  return ["string", "file", "directory", "buffer", "key", "choice"].includes(kind);
}
