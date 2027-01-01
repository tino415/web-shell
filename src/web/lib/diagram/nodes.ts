import type { SyntaxNode } from "../lisp";

export function nodesWithin(node: SyntaxNode): SyntaxNode[] {
  return [node, ...partsOf(node).flatMap(nodesWithin)];
}

function partsOf(node: SyntaxNode): SyntaxNode[] {
  switch (node.kind) {
    case "list":
      return node.dottedTail ? [...node.children, node.dottedTail] : node.children;
    case "vector":
      return node.children;
    case "prefix":
      return [node.target];
    default:
      return [];
  }
}
