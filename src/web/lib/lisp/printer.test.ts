import { describe, expect, it } from "vitest";
import { displayValue, printNode, printValue } from "./printer";
import { readSource } from "./reader";
import type { SyntaxNode } from "./syntax";
import { Cons, intern, list, type LispValue } from "./values";

describe("printValue and displayValue", () => {
  it.each<[LispValue, string, string]>([
    [null, "nil", "nil"],
    [true, "t", "t"],
    [42, "42", "42"],
    [-1.5, "-1.5", "-1.5"],
    ['say "hi"\\', '"say \\"hi\\"\\\\"', 'say "hi"\\'],
    [intern("foo"), "foo", "foo"],
    [intern(":label"), ":label", ":label"],
    [list(1, "a", intern("b")), '(1 "a" b)', "(1 a b)"],
    [new Cons(1, 2), "(1 . 2)", "(1 . 2)"],
    [new Cons(1, new Cons(2, 3)), "(1 2 . 3)", "(1 2 . 3)"],
    [[1, "a"], '[1 "a"]', "[1 a]"],
    [list(intern("quote"), intern("x")), "'x", "'x"],
    [list(intern("function"), intern("car")), "#'car", "#'car"],
    [list(), "nil", "nil"],
  ])("prints %o as %s (prin1) and %s (princ)", (value, printed, displayed) => {
    expect(printValue(value)).toBe(printed);
    expect(displayValue(value)).toBe(displayed);
  });

  it("escapes symbols that would read back differently", () => {
    expect(printValue(intern("a b"))).toBe("a\\ b");
    expect(printValue(intern("12"))).toBe("\\12");
  });
});

describe("printNode", () => {
  it.each([
    "foo",
    ":label",
    "-3",
    "2.5",
    '"line\\nnext \\"quoted\\""',
    "(a (b c) . d)",
    "[1 [2] x]",
    "'x",
    "`(a ,b ,@c)",
    "#'car",
    "()",
    "a\\ b",
  ])("round trips %s through the reader", (text) => {
    const node = readSource(text).forms[0] as SyntaxNode;
    expect(printNode(node)).toBe(text);
    expect(readSource(printNode(node)).forms[0]).toEqual(node);
  });

  it("writes one canonical line", () => {
    const node = readSource("(defun  f\n  (x) ; why\n  ?a)").forms[0] as SyntaxNode;
    expect(printNode(node)).toBe("(defun f (x) 97)");
  });

  it("prints values that read back equal", () => {
    const text = '(1 "two" three [4 5] (6 . 7))';
    const node = readSource(text).forms[0] as SyntaxNode;
    expect(printNode(node)).toBe(text);
  });
});
