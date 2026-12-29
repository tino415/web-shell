import { describe, expect, it } from "vitest";
import { closeBrackets, readSource, readWhatReads } from "./reader";
import { ReadError, type SyntaxNode } from "./syntax";

function readOne(source: string): SyntaxNode {
  const { forms } = readSource(source);
  expect(forms).toHaveLength(1);
  return forms[0] as SyntaxNode;
}

describe("readSource", () => {
  it("reads symbols, keywords and numbers with their spans", () => {
    expect(readSource("foo :label 42").forms).toEqual([
      { kind: "symbol", name: "foo", start: 0, end: 3 },
      { kind: "symbol", name: ":label", start: 4, end: 10 },
      { kind: "number", value: 42, start: 11, end: 13 },
    ]);
  });

  it.each([
    ["-7", -7],
    ["+3", 3],
    ["2.5", 2.5],
    ["-0.25", -0.25],
    [".5", 0.5],
    ["1e3", 1000],
    ["1.5e-2", 0.015],
  ])("reads the number %s", (source, value) => {
    expect(readOne(source)).toMatchObject({ kind: "number", value });
  });

  it.each(["1+", "-", "+", "1-", "a.b", "foo?"])("reads %s as a symbol", (source) => {
    expect(readOne(source)).toMatchObject({ kind: "symbol", name: source });
  });

  it("reads a list with nested positions", () => {
    expect(readOne("(a (b c))")).toEqual({
      kind: "list",
      start: 0,
      end: 9,
      children: [
        { kind: "symbol", name: "a", start: 1, end: 2 },
        {
          kind: "list",
          start: 3,
          end: 8,
          children: [
            { kind: "symbol", name: "b", start: 4, end: 5 },
            { kind: "symbol", name: "c", start: 6, end: 7 },
          ],
        },
      ],
    });
  });

  it("reads a dotted pair", () => {
    expect(readOne("(a . b)")).toEqual({
      kind: "list",
      start: 0,
      end: 7,
      children: [{ kind: "symbol", name: "a", start: 1, end: 2 }],
      dottedTail: { kind: "symbol", name: "b", start: 5, end: 6 },
    });
  });

  it("reads a vector", () => {
    expect(readOne("[1 x]")).toEqual({
      kind: "vector",
      start: 0,
      end: 5,
      children: [
        { kind: "number", value: 1, start: 1, end: 2 },
        { kind: "symbol", name: "x", start: 3, end: 4 },
      ],
    });
  });

  it("reads strings with escapes", () => {
    expect(readOne('"a\\nb\\tc\\\\d\\"e\\e"')).toMatchObject({
      kind: "string",
      value: 'a\nb\tc\\d"e\x1b',
      start: 0,
      end: 17,
    });
  });

  it.each([
    ["'x", "quote"],
    ["`x", "backquote"],
    [",x", "unquote"],
    [",@x", "unquote-splicing"],
    ["#'x", "function"],
  ])("reads the prefix %s", (source, prefix) => {
    expect(readOne(source)).toEqual({
      kind: "prefix",
      prefix,
      start: 0,
      end: source.length,
      target: { kind: "symbol", name: "x", start: source.length - 1, end: source.length },
    });
  });

  it.each([
    ["?a", 97],
    ["?A", 65],
    ["?\\n", 10],
    ["?\\(", 40],
    ["?\\s", 32],
  ])("reads the character %s as a number", (source, value) => {
    expect(readOne(source)).toEqual({ kind: "number", value, start: 0, end: source.length });
  });

  it("collects comments beside the forms", () => {
    const tree = readSource("; top\n(a ; inside\n b)");
    expect(tree.comments).toEqual([
      { text: "; top", start: 0, end: 5 },
      { text: "; inside", start: 9, end: 17 },
    ]);
    expect(tree.forms).toHaveLength(1);
    expect(tree.source).toBe("; top\n(a ; inside\n b)");
  });

  it("reads symbols with escaped characters", () => {
    expect(readOne("a\\ b")).toMatchObject({ kind: "symbol", name: "a b" });
    expect(readOne("\\12")).toMatchObject({ kind: "symbol", name: "12" });
  });

  it.each([
    ["(a b", 0, "Missing )"],
    ["  (a (b)", 2, "Missing )"],
    ["a)", 1, "Unexpected )"],
    ['"abc', 0, "Unterminated string"],
    ["[a b", 0, "Missing ]"],
    ["(a ]", 3, "Unexpected ]"],
    ["( . a)", 2, "Nothing before ."],
    ["(a .)", 3, "Nothing after ."],
    ["(a . b c)", 7, "More than one form after ."],
    ["#x", 0, "Invalid # syntax"],
    ["'", 0, "Nothing after the prefix"],
    ["?", 0, "Missing character after ?"],
    ["?ab", 0, "Invalid character literal"],
    [".", 0, "Unexpected ."],
  ])("rejects %j at offset %i", (source, position, message) => {
    let thrown: unknown;
    try {
      readSource(source);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(ReadError);
    expect(thrown).toMatchObject({ position, message });
  });
});

describe("readWhatReads", () => {
  function partsOf(source: string) {
    const { forms, unreadable } = readWhatReads(source);
    const textOf = ({ start, end }: { start: number; end: number }) => source.slice(start, end);
    return {
      forms: forms.map(textOf),
      unreadable: unreadable.map((part) => [textOf(part), part.message, part.position]),
    };
  }

  it("reads what readSource reads", () => {
    const source = "; top\n(a ; inside\n b)\nfoo 'bar";
    expect(readWhatReads(source)).toEqual({ ...readSource(source), unreadable: [] });
  });

  it.each([
    ["(a\n\n(b)", ["(b)"], [["(a", "Missing )", 0]]],
    ["(a)\n(b [c\n(d)\n", ["(a)", "(d)"], [["(b [c", "Missing ]", 7]]],
    ["(a))\n(b)", ["(a)", "(b)"], [[")", "Unexpected )", 3]]],
    ['(a "x)\n(b "y")', ['(b "y")'], [['(a "x)', "Unterminated string", 3]]],
    [
      "(a\n(b\n(c)",
      ["(c)"],
      [
        ["(a", "Missing )", 0],
        ["(b", "Missing )", 3],
      ],
    ],
    ["(a\n(b))", ["(a\n(b))"], []],
    ["(", [], [["(", "Missing )", 0]]],
    [
      "(a)))\n\nfoo\n  (keep me)\n(b)",
      ["(a)", "foo", "(keep me)", "(b)"],
      [["))", "Unexpected )", 3]],
    ],
    [
      '(defun f ()\n  "Doc.\n(see g) more"\n  (a)\n\n(defun g () 1)',
      ["(defun g () 1)"],
      [['(defun f ()\n  "Doc.\n(see g) more"\n  (a)', "Missing )", 0]],
    ],
    [
      '(f "doc\n(+ 1 2)\nend"\n  "unfinished\n(b)',
      ["(b)"],
      [['(f "doc\n(+ 1 2)\nend"\n  "unfinished', "Unterminated string", 23]],
    ],
  ])("splits %j into forms and parts that do not read", (source, forms, unreadable) => {
    expect(partsOf(source)).toEqual({ forms, unreadable });
  });

  it("keeps the comments inside a part and leaves out those above the next form", () => {
    const tree = readWhatReads("(a ; inside\n\n;; about b\n(b)");
    expect(tree.unreadable).toMatchObject([{ start: 0, end: 11 }]);
    expect(tree.comments.map((comment) => comment.text)).toEqual(["; inside", ";; about b"]);
  });
});

describe("closeBrackets", () => {
  it.each([
    ["(", "()"],
    ["(a [b (c", "(a [b (c)])"],
    ["(a ; why", "(a ; why\n)"],
    ['(a "b', undefined],
    ["(a))", undefined],
    ["(a\\", undefined],
  ])("turns %j into %j", (text, closed) => {
    expect(closeBrackets(text)).toBe(closed);
  });
});
