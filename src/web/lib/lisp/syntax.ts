export interface Span {
  start: number;
  end: number;
}

export type PrefixKind = "quote" | "backquote" | "unquote" | "unquote-splicing" | "function";

export type SyntaxNode =
  | ({ kind: "symbol"; name: string } & Span)
  | ({ kind: "string"; value: string } & Span)
  | ({ kind: "number"; value: number } & Span)
  | ({ kind: "list"; children: SyntaxNode[]; dottedTail?: SyntaxNode } & Span)
  | ({ kind: "vector"; children: SyntaxNode[] } & Span)
  | ({ kind: "prefix"; prefix: PrefixKind; target: SyntaxNode } & Span);

export type ListNode = Extract<SyntaxNode, { kind: "list" }>;

export interface Comment extends Span {
  text: string;
}

export interface SyntaxTree {
  source: string;
  forms: SyntaxNode[];
  comments: Comment[];
}

export interface UnreadablePart extends Span {
  message: string;
  position: number;
}

export interface PartialTree extends SyntaxTree {
  unreadable: UnreadablePart[];
}

export class ReadError extends Error {
  constructor(
    message: string,
    readonly position: number,
  ) {
    super(message);
  }
}
