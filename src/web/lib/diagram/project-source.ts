import { closeBrackets, readWhatReads, type PartialTree, type UnreadablePart } from "../lisp";
import { spanOf, type Diagram, type UnreadableText } from "./diagram";
import { projectTree, type Describe } from "./projection";
import { lineNumberAt } from "./text-layout";

export interface Projection {
  tree: PartialTree;
  diagram: Diagram;
}

export function projectSource(source: string, describe: Describe): Projection {
  const tree = readWhatReads(source);
  const { items, definitions } = projectTree(tree, describe);
  const unreadable = tree.unreadable.map((part) => ({
    type: "unreadable" as const,
    part: unreadableText(source, part),
  }));
  const inOrder = [...items, ...unreadable].sort((a, b) => spanOf(a).start - spanOf(b).start);
  return { tree, diagram: { items: inOrder, definitions } };
}

function unreadableText(source: string, part: UnreadablePart): UnreadableText {
  const text = source.slice(part.start, part.end);
  return {
    ...part,
    text,
    line: lineNumberAt(source, part.position),
    closed: closeBrackets(text),
  };
}
