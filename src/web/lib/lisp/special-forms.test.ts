import { describe, expect, it } from "vitest";
import { createInterpreter } from "./interpreter";
import { printValue } from "./printer";

async function evaluate(source: string): Promise<string> {
  return printValue(await createInterpreter().evaluateSource(source, "test.el"));
}

describe("special forms", () => {
  it.each([
    ["(quote (a b))", "(a b)"],
    ["'x", "x"],
    ["(function car)", "car"],
    ["(funcall #'car '(1 2))", "1"],
    ["(funcall (function (lambda (x) (* x 3))) 2)", "6"],
    ["(if t 1 2)", "1"],
    ["(if nil 1 2 3)", "3"],
    ["(if nil 1)", "nil"],
    ["(when t 1 2)", "2"],
    ["(when nil 1)", "nil"],
    ["(unless nil 1 2)", "2"],
    ["(unless t 1)", "nil"],
    ["(cond (nil 1) ((= 1 1) 2 3) (t 4))", "3"],
    ["(cond (nil 1) (7))", "7"],
    ["(cond (nil 1))", "nil"],
    ["(and)", "t"],
    ["(and 1 2 3)", "3"],
    ["(and 1 nil 3)", "nil"],
    ["(or)", "nil"],
    ["(or nil 2 3)", "2"],
    ["(progn 1 2 3)", "3"],
    ["(progn)", "nil"],
    ["(prog1 1 2 3)", "1"],
    ["(let ((x 1) (y 2) z) (list x y z))", "(1 2 nil)"],
    ["(let ((x 1)) (let ((x 2) (y x)) y))", "1"],
    ["(let* ((x 1) (y (+ x 1))) y)", "2"],
    ["(setq a 1 b (+ a 1))", "2"],
    ["(progn (setq total 5) total)", "5"],
    ["(let ((x 1)) (setq x 9) x)", "9"],
    ['(progn (defvar my-var 3 "Doc.") my-var)', "3"],
    ["(progn (defvar my-var 3) (defvar my-var 4) my-var)", "3"],
    ["(progn (defconst my-const 3) (defconst my-const 4) my-const)", "4"],
    ["(defun double (x) (* 2 x))", "double"],
    ['(progn (defun double (x) "Twice X." (* 2 x)) (double 4))', "8"],
    ["(progn (defun f (a &optional b &rest more) (list a b more)) (f 1))", "(1 nil nil)"],
    ["(progn (defun f (a &optional b &rest more) (list a b more)) (f 1 2 3 4))", "(1 2 (3 4))"],
    ['(progn (defcommand hello (name) "Greet." (concat "Hi " name)) (hello "you"))', '"Hi you"'],
    [
      "(progn (defmacro my-inc (place) (list 'setq place (list '1+ place))) (let ((n 1)) (my-inc n) n))",
      "2",
    ],
    ["((lambda (x) (+ x 1)) 1)", "2"],
    ["(let ((n 0)) (while (< n 5) (setq n (1+ n))) n)", "5"],
    ["(while nil)", "nil"],
    ["(let (out) (dolist (x '(1 2 3)) (push x out)) out)", "(3 2 1)"],
    ["(dolist (x '(1 2) 'done))", "done"],
    ["(let (out) (dotimes (i 3) (push i out)) out)", "(2 1 0)"],
    ["(dotimes (i 3 i))", "3"],
    ["(catch 'done (throw 'done 42) 1)", "42"],
    ["(catch 'outer (catch 'inner (throw 'outer 1)) 2)", "1"],
    ["(condition-case nil (car 1) (error 'caught))", "caught"],
    ["(let ((log nil)) (unwind-protect 1 (setq log 2)))", "1"],
    ["(ignore-errors (car 1))", "nil"],
    ["(ignore-errors 5)", "5"],
    ["(let ((x 2) (ys '(3 4))) `(a ,x ,@ys b))", "(a 2 3 4 b)"],
    ["(let ((x 2)) `(a . ,x))", "(a . 2)"],
    ["(let ((x 2)) `[a ,x])", "[a 2]"],
    ["`(a `(b ,(c ,(+ 1 2))))", "(a `(b ,(c 3)))"],
    ["(let ((stack '(1))) (push 2 stack))", "(2 1)"],
    ["(let ((stack '(1 2))) (list (pop stack) stack))", "(1 (2))"],
    [":keyword", ":keyword"],
    ["[1 (+ 1 1)]", "[1 (+ 1 1)]"],
  ])("%s gives %s", async (source, expected) => {
    expect(await evaluate(source)).toBe(expected);
  });

  it("describes each special form with a doc line and parameters", () => {
    const interpreter = createInterpreter();
    const names = [
      "quote",
      "function",
      "if",
      "when",
      "unless",
      "cond",
      "and",
      "or",
      "progn",
      "prog1",
      "let",
      "let*",
      "setq",
      "defvar",
      "defconst",
      "defun",
      "defcommand",
      "defmacro",
      "lambda",
      "while",
      "dolist",
      "dotimes",
      "catch",
      "throw",
      "condition-case",
      "unwind-protect",
      "ignore-errors",
      "`",
    ];
    for (const name of names) {
      const description = interpreter.describeFunction(name);
      expect(description, name).toMatchObject({ name, kind: "special-form", native: true });
      expect(description?.doc, name).toMatch(/\S/);
    }
    expect(interpreter.describeFunction("if")?.parameters).toEqual([
      { name: "condition", kind: "expression" },
      { name: "then", kind: "expression" },
      { name: "else", kind: "expression", rest: true },
    ]);
  });

  it("rejects a special form with too few arguments", async () => {
    await expect(evaluate("(if)")).rejects.toMatchObject({
      condition: "wrong-number-of-arguments",
    });
  });
});

describe("closures and scope", () => {
  it("closes over lexical variables", async () => {
    expect(
      await evaluate(`
        (defun make-counter ()
          (let ((count 0))
            (lambda () (setq count (1+ count)))))
        (let ((a (make-counter)) (b (make-counter)))
          (funcall a) (funcall a) (funcall b)
          (list (funcall a) (funcall b)))`),
    ).toBe("(3 2)");
  });

  it("gives each dolist iteration its own binding", async () => {
    expect(
      await evaluate(`
        (let (fns)
          (dolist (x '(1 2 3)) (push (lambda () x) fns))
          (mapcar #'funcall fns))`),
    ).toBe("(3 2 1)");
  });

  it("keeps functions and variables in separate namespaces", async () => {
    expect(await evaluate("(progn (defun item () 'fn) (setq item 'var) (list (item) item))")).toBe(
      "(fn var)",
    );
  });

  it("does not let a function see the lexical variables of its caller", async () => {
    await expect(
      evaluate("(progn (defun peek () hidden) (let ((hidden 1)) (peek)))"),
    ).rejects.toMatchObject({
      condition: "void-variable",
    });
  });

  it("binds a special variable dynamically and restores it", async () => {
    expect(
      await evaluate(`
        (defvar depth 0)
        (defun current-depth () depth)
        (list (let ((depth 5)) (current-depth)) (current-depth))`),
    ).toBe("(5 0)");
  });

  it("restores a special variable when the body signals", async () => {
    expect(
      await evaluate(`
        (defvar mode 'normal)
        (ignore-errors (let ((mode 'special)) (error "boom")))
        mode`),
    ).toBe("normal");
  });

  it("expands macros written with backquote", async () => {
    expect(
      await evaluate(`
        (defmacro my-unless (condition &rest body)
          \`(if ,condition nil ,@body))
        (list (my-unless nil 1 2) (my-unless t 1))`),
    ).toBe("(2 nil)");
  });
});
