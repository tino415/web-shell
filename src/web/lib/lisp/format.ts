import { printNode } from "./printer";
import { readSource } from "./reader";
import type { Comment, SyntaxNode } from "./syntax";
import { PREFIX_TEXT } from "./tokens";

const MAX_WIDTH = 80;

interface BodyLayout {
  argumentsOnFirstLine: number;
  distinguishedArguments: number;
}

const DEFINITION: BodyLayout = { argumentsOnFirstLine: 2, distinguishedArguments: 0 };
const ONE_ARGUMENT: BodyLayout = { argumentsOnFirstLine: 1, distinguishedArguments: 0 };

const BODY_LAYOUTS: Record<string, BodyLayout> = {
  defun: DEFINITION,
  defmacro: DEFINITION,
  defcommand: DEFINITION,
  lambda: ONE_ARGUMENT,
  let: ONE_ARGUMENT,
  "let*": ONE_ARGUMENT,
  when: ONE_ARGUMENT,
  unless: ONE_ARGUMENT,
  while: ONE_ARGUMENT,
  dolist: ONE_ARGUMENT,
  dotimes: ONE_ARGUMENT,
  progn: { argumentsOnFirstLine: 0, distinguishedArguments: 0 },
  "condition-case": { argumentsOnFirstLine: 1, distinguishedArguments: 1 },
  "unwind-protect": { argumentsOnFirstLine: 0, distinguishedArguments: 1 },
};

type SequenceNode = Extract<SyntaxNode, { kind: "list" | "vector" }>;

interface Row {
  column: number;
  nodes: SyntaxNode[];
}

export function formatForm(text: string, indentColumn = 0): string {
  const tree = readSource(text);
  const formatter = new Formatter(tree.comments);
  const outsideForms = tree.comments.filter(
    (comment) => !tree.forms.some((form) => contains(form, comment)),
  );
  return [...tree.forms, ...outsideForms]
    .sort((a, b) => a.start - b.start)
    .map((item) => ("kind" in item ? formatter.format(item, indentColumn, 0) : item.text))
    .join(`\n${indent(indentColumn)}`);
}

class Formatter {
  constructor(private readonly comments: readonly Comment[]) {}

  format(node: SyntaxNode, column: number, closers: number): string {
    const flat = printNode(node);
    const fits = column + flat.length + closers <= MAX_WIDTH;
    if (fits && !this.containsComment(node)) return flat;
    switch (node.kind) {
      case "list":
        if (node.dottedTail || node.children.length === 0) return flat;
        return this.formatSequence(node, column, closers, this.listRows(node.children, column));
      case "vector":
        if (node.children.length === 0) return flat;
        return this.formatSequence(node, column, closers, alignedRows(node.children, column + 1));
      case "prefix": {
        const prefix = PREFIX_TEXT[node.prefix];
        return prefix + this.format(node.target, column + prefix.length, closers);
      }
      default:
        return flat;
    }
  }

  private listRows(children: SyntaxNode[], column: number): Row[] {
    const [head, ...args] = children as [SyntaxNode, ...SyntaxNode[]];
    if (head.kind !== "symbol" || args.length === 0) return alignedRows(children, column + 1);
    const layout = BODY_LAYOUTS[head.name];
    if (layout) return bodyRows(head, args, layout, column);
    const [first, ...others] = args as [SyntaxNode, ...SyntaxNode[]];
    const argumentColumn = column + printNode(head).length + 2;
    return [{ column: column + 1, nodes: [head, first] }, ...alignedRows(others, argumentColumn)];
  }

  private formatSequence(
    node: SequenceNode,
    column: number,
    closers: number,
    plannedRows: Row[],
  ): string {
    const [open, close] = node.kind === "list" ? ["(", ")"] : ["[", "]"];
    const comments = this.commentsDirectlyIn(node);
    const rows = splitRowsAtComments(plannedRows, comments);
    let pending = 0;
    let text = open;
    let lineColumn = column + open.length;
    rows.forEach((row, rowIndex) => {
      const firstNode = row.nodes[0] as SyntaxNode;
      if (rowIndex > 0) {
        while (
          pending < comments.length &&
          (comments[pending] as Comment).start < firstNode.start
        ) {
          text += `\n${indent(row.column)}${(comments[pending] as Comment).text}`;
          pending += 1;
        }
        text += `\n${indent(row.column)}`;
        lineColumn = row.column;
      }
      row.nodes.forEach((child, index) => {
        if (index > 0) {
          text += " ";
          lineColumn += 1;
        }
        const closesList = rowIndex === rows.length - 1 && index === row.nodes.length - 1;
        const childText = this.format(child, lineColumn, closesList ? closers + 1 : 0);
        text += childText;
        lineColumn = columnAfter(childText, lineColumn);
      });
    });
    const trailing = comments.slice(pending);
    if (trailing.length > 0) {
      const trailingColumn = (rows.at(-1) as Row).column;
      for (const comment of trailing) text += `\n${indent(trailingColumn)}${comment.text}`;
      text += `\n${indent(trailingColumn)}`;
    }
    return text + close;
  }

  private containsComment(node: SyntaxNode): boolean {
    return this.comments.some((comment) => contains(node, comment));
  }

  private commentsDirectlyIn(node: SequenceNode): Comment[] {
    const children =
      node.kind === "list" && node.dottedTail ? [...node.children, node.dottedTail] : node.children;
    return this.comments.filter(
      (comment) => contains(node, comment) && !children.some((child) => contains(child, comment)),
    );
  }
}

function bodyRows(head: SyntaxNode, args: SyntaxNode[], layout: BodyLayout, column: number): Row[] {
  const bodyStart = layout.argumentsOnFirstLine + layout.distinguishedArguments;
  const distinguished = args.slice(layout.argumentsOnFirstLine, bodyStart);
  return [
    { column: column + 1, nodes: [head, ...args.slice(0, layout.argumentsOnFirstLine)] },
    ...distinguished.map((node) => ({ column: column + 4, nodes: [node] })),
    ...alignedRows(args.slice(bodyStart), column + 2),
  ];
}

function alignedRows(nodes: SyntaxNode[], column: number): Row[] {
  const rows: Row[] = [];
  for (let index = 0; index < nodes.length; index++) {
    const node = nodes[index] as SyntaxNode;
    const next = nodes[index + 1];
    if (isKeyword(node) && next) {
      rows.push({ column, nodes: [node, next] });
      index += 1;
    } else {
      rows.push({ column, nodes: [node] });
    }
  }
  return rows;
}

function splitRowsAtComments(rows: Row[], comments: Comment[]): Row[] {
  return rows.flatMap((row) => {
    const split: Row[] = [{ column: row.column, nodes: [] }];
    row.nodes.forEach((node, index) => {
      const previous = row.nodes[index - 1];
      const commentBefore =
        previous &&
        comments.some((comment) => comment.start >= previous.end && comment.start < node.start);
      if (commentBefore) split.push({ column: row.column, nodes: [] });
      (split.at(-1) as Row).nodes.push(node);
    });
    return split;
  });
}

function isKeyword(node: SyntaxNode): boolean {
  return node.kind === "symbol" && node.name.startsWith(":");
}

function contains(node: SyntaxNode, comment: Comment): boolean {
  return comment.start >= node.start && comment.end <= node.end;
}

function columnAfter(text: string, startColumn: number): number {
  const lastNewline = text.lastIndexOf("\n");
  return lastNewline === -1 ? startColumn + text.length : text.length - lastNewline - 1;
}

function indent(column: number): string {
  return " ".repeat(column);
}
