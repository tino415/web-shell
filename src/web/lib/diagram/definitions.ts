import type {
  FunctionDescription,
  ListNode,
  Parameter,
  ParameterKind,
  SyntaxNode,
  SyntaxTree,
} from "../lisp";
import type {
  Body,
  Definition,
  DefinitionHead,
  DefinitionParameter,
  Step,
  TextField,
} from "./diagram";

const DEFINITION_HEADS = new Set<string>(["defcommand", "defun", "defmacro"]);
const PARAMETER_KINDS = new Set<string>([
  "string",
  "number",
  "boolean",
  "file",
  "directory",
  "buffer",
  "command",
  "function",
  "variable",
  "key",
  "choice",
  "expression",
]);

const DEFINITION_OPTIONS = new Set<string>([":button", ":label", ":category"]);

type DefinitionOption = ":button" | ":label" | ":category";
type StepsOf = (body: Omit<Body, "steps">) => Step[];

export function isDefinitionForm(node: SyntaxNode): node is ListNode {
  if (node.kind !== "list") return false;
  const [head, name, parameters] = node.children;
  return (
    head?.kind === "symbol" &&
    DEFINITION_HEADS.has(head.name) &&
    name?.kind === "symbol" &&
    (parameters?.kind === "list" || (parameters?.kind === "symbol" && parameters.name === "nil"))
  );
}

export function definitionsOf(tree: SyntaxTree, stepsOf: StepsOf): Definition[] {
  return tree.forms.filter(isDefinitionForm).map((node) => definitionOf(node, stepsOf));
}

function definitionOf(node: ListNode, stepsOf: StepsOf): Definition {
  const [headNode, nameNode, parameterList] = node.children as [SyntaxNode, SyntaxNode, SyntaxNode];
  const head = (headNode as { name: string }).name as DefinitionHead;
  let index = 3;
  const doc = docAt(node, head);
  if (doc) index += 1;
  const options: Partial<Record<DefinitionOption, TextField>> = {};
  while (head === "defcommand") {
    const keyword = node.children[index];
    const value = node.children[index + 1];
    if (keyword?.kind !== "symbol" || value?.kind !== "string") break;
    if (!isOption(keyword.name)) break;
    options[keyword.name] = {
      text: value.value,
      start: value.start,
      end: value.end,
    };
    index += 2;
  }
  const bounds = {
    container: node,
    elements: node.children,
    first: index,
    end: node.children.length,
  };
  return {
    head,
    node,
    start: node.start,
    end: node.end,
    name: textField(nameNode, (nameNode as { name: string }).name),
    parameterList,
    parameters: parametersOf(parameterList, head),
    doc,
    button: options[":button"] ?? options[":label"],
    category: options[":category"],
    body: { ...bounds, steps: stepsOf(bounds) },
  };
}

function isOption(keyword: string): keyword is DefinitionOption {
  return DEFINITION_OPTIONS.has(keyword);
}

function docAt(node: ListNode, head: DefinitionHead): TextField | undefined {
  const candidate = node.children[3];
  if (candidate?.kind !== "string") return undefined;
  const bodyFollows = node.children.length > 4;
  if (!bodyFollows && head !== "defcommand") return undefined;
  return textField(candidate, candidate.value);
}

function textField(node: SyntaxNode, text: string): TextField {
  return { text, start: node.start, end: node.end };
}

function parametersOf(list: SyntaxNode, head: DefinitionHead): DefinitionParameter[] {
  if (list.kind !== "list") return [];
  const parameters: DefinitionParameter[] = [];
  let mode: "required" | "optional" | "rest" = "required";
  for (const item of list.children) {
    if (item.kind === "symbol" && item.name === "&optional") mode = "optional";
    else if (item.kind === "symbol" && item.name === "&rest") mode = "rest";
    else {
      const parameter = head === "defcommand" ? commandParameter(item) : plainParameter(item);
      if (!parameter) continue;
      if (mode === "optional") parameter.optional = true;
      if (mode === "rest") parameter.rest = true;
      parameters.push(parameter);
    }
  }
  return parameters;
}

function plainParameter(item: SyntaxNode): DefinitionParameter | undefined {
  if (item.kind !== "symbol") return undefined;
  return { name: item.name, start: item.start, end: item.end };
}

function commandParameter(item: SyntaxNode): DefinitionParameter | undefined {
  if (item.kind === "symbol") {
    return { name: item.name, kind: "string", start: item.start, end: item.end };
  }
  if (item.kind !== "list") return undefined;
  const [name, kind, prompt, ...choices] = item.children;
  if (name?.kind !== "symbol") return undefined;
  const parameter: DefinitionParameter = { name: name.name, start: item.start, end: item.end };
  if (kind?.kind === "symbol" && PARAMETER_KINDS.has(kind.name)) {
    parameter.kind = kind.name as ParameterKind;
  }
  if (prompt?.kind === "string") parameter.prompt = prompt.value;
  if (parameter.kind === "choice") parameter.choices = choices.flatMap(textOfAString);
  return parameter;
}

function textOfAString(node: SyntaxNode): string[] {
  return node.kind === "string" ? [node.value] : [];
}

export function describeDefinition(definition: Definition): FunctionDescription {
  const parameters: Parameter[] = definition.parameters.map((parameter) => ({
    name: parameter.name,
    kind: parameter.kind ?? "expression",
    ...(parameter.prompt === undefined ? {} : { prompt: parameter.prompt }),
    ...(parameter.choices === undefined ? {} : { choices: parameter.choices }),
    ...(parameter.optional ? { optional: true } : {}),
    ...(parameter.rest ? { rest: true } : {}),
  }));
  return {
    name: definition.name.text,
    kind:
      definition.head === "defcommand"
        ? "command"
        : definition.head === "defun"
          ? "function"
          : "macro",
    doc: definition.doc?.text ?? "",
    parameters,
    native: false,
    ...(definition.button ? { button: definition.button.text } : {}),
    ...(definition.category ? { category: definition.category.text } : {}),
  };
}
