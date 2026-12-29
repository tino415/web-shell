import { describe, expect, it } from "vitest";
import { LispError } from "./contract";
import { createInterpreter } from "./interpreter";
import { printValue } from "./printer";

async function evaluate(source: string, origin = "test.el"): Promise<string> {
  return printValue(await createInterpreter().evaluateSource(source, origin));
}

async function failure(source: string): Promise<LispError> {
  try {
    await createInterpreter().evaluateSource(source, "test.el");
  } catch (error) {
    if (error instanceof LispError) return error;
    throw error;
  }
  throw new Error(`no error from ${source}`);
}

describe("errors", () => {
  it("signals error with a formatted message", async () => {
    const error = await failure('(error "Bad %s: %d" "count" 3)');
    expect(error).toMatchObject({ condition: "error", message: "Bad count: 3" });
    expect(printValue(error.data)).toBe('("Bad count: 3")');
  });

  it("signals user-error", async () => {
    expect(await failure('(user-error "No file here")')).toMatchObject({
      condition: "user-error",
      message: "No file here",
    });
  });

  it("signals a condition with data", async () => {
    const error = await failure("(signal 'my-condition '(1 2))");
    expect(error.condition).toBe("my-condition");
    expect(printValue(error.data)).toBe("(1 2)");
  });

  it.each([
    [
      "(no-such-function 1)",
      "void-function",
      "Symbol's function definition is void: no-such-function",
    ],
    ["no-such-variable", "void-variable", "Symbol's value as variable is void: no-such-variable"],
    ["(car 1 2)", "wrong-number-of-arguments", "Wrong number of arguments: car, 2"],
    [
      "(progn (defun one (x) x) (one))",
      "wrong-number-of-arguments",
      "Wrong number of arguments: one, 0",
    ],
    ['(+ 1 "a")', "wrong-type-argument", 'Wrong type argument: numberp, "a"'],
    ["(throw 'nowhere 1)", "no-catch", "No catch for tag: nowhere, 1"],
    ["(/ 1 0)", "arith-error", "Arithmetic error"],
  ])("%s signals %s", async (source, condition, message) => {
    expect(await failure(source)).toMatchObject({ condition, message });
  });

  it("turns a JavaScript exception from a native into an error", async () => {
    const interpreter = createInterpreter();
    interpreter.defineFunction({
      name: "explode",
      doc: "Throw.",
      parameters: [],
      run: () => {
        throw new TypeError("it broke");
      },
    });
    await expect(interpreter.evaluateSource("(explode)", "test.el")).rejects.toMatchObject({
      condition: "error",
      message: "it broke",
    });
    expect(
      printValue(
        await interpreter.evaluateSource("(condition-case err (explode) (error err))", "test.el"),
      ),
    ).toBe('(error "it broke")');
  });

  it("sets the location of the innermost call form once", async () => {
    const source = "(defun outer () (inner 1))\n(outer)";
    const error = await failure(source);
    expect(error.location).toEqual({ origin: "test.el", start: 16, end: 25 });
    expect(source.slice(16, 25)).toBe("(inner 1)");
  });

  it("locates an unbound variable at the top level", async () => {
    expect((await failure("1 missing")).location).toEqual({ origin: "test.el", start: 2, end: 9 });
  });

  it("reports a read error as a lisp error with its offset", async () => {
    expect(await failure("(a (b)")).toMatchObject({
      condition: "end-of-file",
      location: { origin: "test.el", start: 0, end: 1 },
    });
    expect(await failure("a)")).toMatchObject({ condition: "invalid-read-syntax" });
  });
});

describe("condition-case", () => {
  it.each([
    ["error matches any error", '(condition-case e (error "x") (error (car e)))', "error"],
    ["error matches a void-function", "(condition-case e (nope) (error (car e)))", "void-function"],
    [
      "error matches a user-error",
      '(condition-case e (user-error "x") (error (car e)))',
      "user-error",
    ],
    [
      "an exact condition matches",
      "(condition-case e (car 1) (wrong-type-argument 'exact))",
      "exact",
    ],
    [
      "a list of conditions matches",
      "(condition-case e (nope) ((void-variable void-function) 'listed))",
      "listed",
    ],
    ["t matches all", "(condition-case e (signal 'quit nil) (t 'any))", "any"],
    ["quit matches a quit", "(condition-case e (signal 'quit nil) (quit 'stopped))", "stopped"],
    [
      "the first matching handler wins",
      "(condition-case e (nope) (void-function 1) (error 2))",
      "1",
    ],
    [
      "the variable holds condition and data",
      "(condition-case e (signal 'my-error '(1 2)) (error e))",
      "(my-error 1 2)",
    ],
    ["the body value passes through", "(condition-case e (+ 1 2) (error 'never))", "3"],
    [
      "a :success handler sees the value",
      "(condition-case v (+ 1 2) (:success (* v 10)) (error 'never))",
      "30",
    ],
    ["a handler with no body gives nil", "(condition-case nil (nope) (error))", "nil"],
    [
      "error-message-string reads the variable",
      "(condition-case e (nope) (error (error-message-string e)))",
      '"Symbol\'s function definition is void: nope"',
    ],
  ])("%s", async (_name, source, expected) => {
    expect(await evaluate(source)).toBe(expected);
  });

  it("does not catch a quit with an error handler", async () => {
    expect(await failure("(condition-case e (signal 'quit nil) (error 'caught))")).toMatchObject({
      condition: "quit",
    });
  });

  it("lets a non-matching error through", async () => {
    expect(await failure("(condition-case e (nope) (void-variable 'wrong))")).toMatchObject({
      condition: "void-function",
    });
  });

  it("does not catch a throw", async () => {
    expect(await evaluate("(catch 'tag (condition-case e (throw 'tag 'thrown) (t 'caught)))")).toBe(
      "thrown",
    );
  });
});

describe("unwind-protect", () => {
  it("runs the unwind forms after an error", async () => {
    expect(
      await evaluate(`
        (defvar cleaned nil)
        (ignore-errors (unwind-protect (error "fail") (setq cleaned 'yes)))
        cleaned`),
    ).toBe("yes");
  });

  it("runs the unwind forms after a throw", async () => {
    expect(
      await evaluate(`
        (let ((cleaned nil))
          (list (catch 'out (unwind-protect (throw 'out 1) (setq cleaned t))) cleaned))`),
    ).toBe("(1 t)");
  });
});
