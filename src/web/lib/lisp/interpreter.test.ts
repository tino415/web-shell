import { describe, expect, it } from "vitest";
import type { TraceEvent } from "./contract";
import { createInterpreter } from "./interpreter";
import { printNode, printValue } from "./printer";
import { intern } from "./values";

const TEST_HERE = `(defcommand test-here ()
  "Save, then run the tests of this file's project."
  :button "Test"
  (save)
  (let ((root (project-root (buffer-file))))
    (terminal-run (concat "cd " root " && pnpm test"))))`;

function later<T>(value: T): Promise<T> {
  return new Promise((resolve) => setTimeout(() => resolve(value), 1));
}

describe("the interpreter", () => {
  it("runs the test-here command against natives", async () => {
    const interpreter = createInterpreter();
    const calls: string[] = [];
    interpreter.defineFunction({
      name: "save",
      doc: "Save.",
      parameters: [],
      run: async () => {
        calls.push("save");
        await later(null);
      },
    });
    interpreter.defineFunction({
      name: "buffer-file",
      doc: "File.",
      parameters: [],
      run: () => "/src/app/main.ts",
    });
    interpreter.defineFunction({
      name: "project-root",
      doc: "Root.",
      parameters: [{ name: "file", kind: "file" }],
      run: (file) => later(String(file).replace(/\/[^/]*\/[^/]*$/, "")),
    });
    interpreter.defineFunction({
      name: "terminal-run",
      doc: "Run.",
      parameters: [{ name: "command", kind: "string" }],
      run: (command) => {
        calls.push(String(command));
        return true;
      },
    });

    await interpreter.evaluateSource(TEST_HERE, "init.el");
    expect(await interpreter.call("test-here", [])).toBe(true);
    expect(calls).toEqual(["save", "cd /src && pnpm test"]);
    expect(interpreter.describeFunction("test-here")).toMatchObject({
      kind: "command",
      button: "Test",
      doc: "Save, then run the tests of this file's project.",
      parameters: [],
    });
  });

  describe("with a former name", () => {
    function interpreterWithAFormerName() {
      const interpreter = createInterpreter();
      interpreter.defineFunction({
        name: "greet",
        doc: "Say hello.",
        parameters: [],
        interactive: true,
        run: () => "hello",
      });
      interpreter.acceptFormerName("salute", "greet");
      return interpreter;
    }

    it("a call by a former name runs the current function", async () => {
      const interpreter = interpreterWithAFormerName();
      expect(await interpreter.evaluateSource("(salute)", "t.el")).toBe("hello");
      expect(await interpreter.evaluateSource("(funcall 'salute)", "t.el")).toBe("hello");
      expect(interpreter.describeFunction("salute")?.name).toBe("greet");
      expect(interpreter.describeFunctions().map(({ name }) => name)).not.toContain("salute");
    });

    it("a definition under a former name wins over the table", async () => {
      const interpreter = interpreterWithAFormerName();
      await interpreter.evaluateSource('(defcommand salute () "Mine." "at ease")', "t.el");
      expect(await interpreter.evaluateSource("(salute)", "t.el")).toBe("at ease");
      expect(interpreter.describeFunction("salute")).toMatchObject({
        name: "salute",
        doc: "Mine.",
      });
      expect(await interpreter.evaluateSource("(greet)", "t.el")).toBe("hello");
    });

    it("a former name still reaches the native after its current name is defined again", async () => {
      const interpreter = interpreterWithAFormerName();
      await interpreter.evaluateSource('(defcommand greet () (concat (salute) " again"))', "t.el");
      expect(await interpreter.evaluateSource("(greet)", "t.el")).toBe("hello again");
      expect(await interpreter.evaluateSource("(salute)", "t.el")).toBe("hello");
    });
  });

  it("a command whose only form is a string takes it as its doc", async () => {
    const interpreter = createInterpreter();
    await interpreter.evaluateSource('(defcommand greet () "Say hello.")', "t.el");
    expect(interpreter.describeFunction("greet")?.doc).toBe("Say hello.");
    expect(await interpreter.evaluateSource("(greet)", "t.el")).toBeNull();
    await interpreter.evaluateSource('(defun word () "hello")', "t.el");
    expect(await interpreter.evaluateSource("(word)", "t.el")).toBe("hello");
  });

  it("awaits a native that returns a promise without the script saying so", async () => {
    const interpreter = createInterpreter();
    interpreter.defineFunction({
      name: "fetch-number",
      doc: "Later.",
      parameters: [],
      run: () => later(20),
    });
    expect(await interpreter.evaluateSource("(+ (fetch-number) 1)", "t.el")).toBe(21);
  });

  it("passes native results through fromHost", async () => {
    const interpreter = createInterpreter();
    interpreter.defineFunction({
      name: "names",
      doc: "List.",
      parameters: [],
      run: () => ["a", "b"],
    });
    interpreter.defineFunction({
      name: "nothing",
      doc: "Nil.",
      parameters: [],
      run: () => undefined,
    });
    interpreter.defineFunction({ name: "no", doc: "False.", parameters: [], run: () => false });
    expect(
      printValue(await interpreter.evaluateSource("(list (names) (nothing) (no))", "t.el")),
    ).toBe('(("a" "b") nil nil)');
  });

  it("keeps a dynamic binding across an awaited native", async () => {
    const interpreter = createInterpreter();
    interpreter.defineFunction({
      name: "slow-read",
      doc: "Reads the variable after a wait.",
      parameters: [],
      run: async () => {
        await later(null);
        return interpreter.variable("indent-width");
      },
    });
    const source = `
      (defvar indent-width 2)
      (list (let ((indent-width 8)) (slow-read)) (slow-read))`;
    expect(printValue(await interpreter.evaluateSource(source, "t.el"))).toBe("(8 2)");
  });

  it("reads and sets a computed variable through its native", async () => {
    const interpreter = createInterpreter();
    let fontSize = 14;
    interpreter.defineVariable({
      name: "font-size",
      doc: "The font size.",
      kind: "number",
      get: () => fontSize,
      set: (value) => {
        fontSize = Number(value);
      },
    });
    expect(await interpreter.evaluateSource("(setq font-size (+ font-size 2))", "t.el")).toBe(16);
    expect(fontSize).toBe(16);
    fontSize = 20;
    expect(await interpreter.evaluateSource("font-size", "t.el")).toBe(20);
    expect(await interpreter.evaluateSource("(let ((font-size 30)) font-size)", "t.el")).toBe(30);
    expect(fontSize).toBe(20);
  });

  it("refuses to set a computed variable without a setter", async () => {
    const interpreter = createInterpreter();
    interpreter.defineVariable({ name: "version", doc: "Version.", get: () => "1" });
    await expect(interpreter.evaluateSource('(setq version "2")', "t.el")).rejects.toMatchObject({
      condition: "setting-constant",
    });
  });

  it("gives Lisp access to plain native variables", async () => {
    const interpreter = createInterpreter();
    interpreter.defineVariable({ name: "tab-width", doc: "Tab width.", value: 4 });
    expect(await interpreter.evaluateSource("(setq tab-width (* tab-width 2))", "t.el")).toBe(8);
    expect(interpreter.variable("tab-width")).toBe(8);
    interpreter.setVariable("tab-width", 3);
    expect(interpreter.isBound("tab-width")).toBe(true);
    expect(await interpreter.evaluateSource("tab-width", "t.el")).toBe(3);
  });

  it("makes a global when setq names an unknown variable", async () => {
    const interpreter = createInterpreter();
    expect(interpreter.isBound("fresh")).toBe(false);
    await interpreter.evaluateSource("(setq fresh 1)", "t.el");
    expect(interpreter.variable("fresh")).toBe(1);
  });

  it("traces each list form with its node and value", async () => {
    const interpreter = createInterpreter();
    const events: TraceEvent[] = [];
    const stop = interpreter.onTrace((event) => events.push(event));
    await interpreter.evaluateSource("(+ 1 (* 2 3))", "t.el");
    expect(events.map((event) => [event.origin, printNode(event.node), event.value])).toEqual([
      ["t.el", "(* 2 3)", 6],
      ["t.el", "(+ 1 (* 2 3))", 7],
    ]);
    stop();
    await interpreter.evaluateSource("(+ 1 1)", "t.el");
    expect(events).toHaveLength(2);
  });

  it("stops a runaway loop after requestQuit", async () => {
    const interpreter = createInterpreter();
    const running = interpreter.evaluateSource("(while t)", "t.el");
    setTimeout(() => interpreter.requestQuit(), 20);
    await expect(running).rejects.toMatchObject({ condition: "quit" });
    expect(await interpreter.evaluateSource("(+ 1 1)", "t.el")).toBe(2);
  });

  it("ignores requestQuit while nothing runs", async () => {
    const interpreter = createInterpreter();
    interpreter.requestQuit();
    expect(await interpreter.evaluateSource("(+ 1 1)", "t.el")).toBe(2);
  });

  describe("a wait of a native that Quit may end", () => {
    function interpreterThatWaitsFor(wait: Promise<unknown>) {
      const interpreter = createInterpreter();
      interpreter.defineFunction({
        name: "wait",
        doc: "",
        parameters: [],
        run: () => interpreter.waitOrQuit(wait),
      });
      return interpreter;
    }

    it("is ended by requestQuit, and a later evaluation runs to its end", async () => {
      const interpreter = interpreterThatWaitsFor(new Promise(() => undefined));
      const waiting = interpreter.evaluateSource("(wait)", "t.el");
      setTimeout(() => interpreter.requestQuit(), 1);
      await expect(waiting).rejects.toMatchObject({ condition: "quit", message: "Quit" });
      expect(await interpreter.evaluateSource("(+ 1 1)", "t.el")).toBe(2);
    });

    it("leaves no Quit behind for the forms that catch it", async () => {
      const interpreter = interpreterThatWaitsFor(new Promise(() => undefined));
      const source = "(condition-case nil (wait) (quit (let ((n 0)) (setq n (1+ n)) n)))";
      const waiting = interpreter.evaluateSource(source, "t.el");
      setTimeout(() => interpreter.requestQuit(), 1);
      expect(await waiting).toBe(1);
    });

    it("gives its value or its failure when nobody quits", async () => {
      expect(await interpreterThatWaitsFor(later(7)).evaluateSource("(wait)", "t.el")).toBe(7);
      const failing = interpreterThatWaitsFor(Promise.reject(new Error("no")));
      await expect(failing.evaluateSource("(wait)", "t.el")).rejects.toMatchObject({
        condition: "error",
        message: "no",
      });
    });

    it("once over, leaves Quit to stop the forms behind it", async () => {
      const interpreter = interpreterThatWaitsFor(later(null));
      const running = interpreter.evaluateSource("(wait) (while t)", "t.el");
      setTimeout(() => interpreter.requestQuit(), 30);
      await expect(running).rejects.toMatchObject({ condition: "quit" });
    });
  });

  it("gives the event loop a turn during a long evaluation", async () => {
    const interpreter = createInterpreter();
    let timerRan = false;
    setTimeout(() => {
      timerRan = true;
    }, 0);
    const seen = await interpreter.evaluateSource(
      "(let ((n 0)) (while (< n 5000) (setq n (1+ n))) n)",
      "t.el",
    );
    expect(seen).toBe(5000);
    expect(timerRan).toBe(true);
  });

  it("signals an error past the nesting limit", async () => {
    const interpreter = createInterpreter();
    const source = "(defun forever (n) (forever (1+ n))) (forever 0)";
    await expect(interpreter.evaluateSource(source, "t.el")).rejects.toMatchObject({
      condition: "excessive-lisp-nesting",
    });
    expect(
      printValue(
        await interpreter.evaluateSource(
          "(condition-case nil (forever 0) (error 'caught))",
          "t.el",
        ),
      ),
    ).toBe("caught");
  });

  it("allows deep recursion below the limit", async () => {
    const interpreter = createInterpreter();
    const source = "(defun count-down (n) (if (= n 0) 'done (count-down (1- n)))) (count-down 400)";
    expect(printValue(await interpreter.evaluateSource(source, "t.el"))).toBe("done");
  });

  it("records where Lisp definitions are", async () => {
    const interpreter = createInterpreter();
    const source = '(defvar my-width 3 "Width.")\n(defun my-fn () 1)';
    await interpreter.evaluateSource(source, "config.el");
    expect(interpreter.describeFunction("my-fn")?.definedAt).toEqual({
      origin: "config.el",
      start: 29,
      end: 47,
    });
    expect(
      interpreter.describeVariables().find((variable) => variable.name === "my-width"),
    ).toEqual({
      name: "my-width",
      doc: "Width.",
      value: 3,
      kind: undefined,
      choices: undefined,
      definedAt: { origin: "config.el", start: 0, end: 28 },
    });
  });

  it("tells listeners when definitions change", async () => {
    const interpreter = createInterpreter();
    let changes = 0;
    interpreter.onDefinitionsChanged(() => (changes += 1));
    await interpreter.evaluateSource(
      "(defun a () 1) (defcommand b () 1) (defmacro c () 1) (defvar d 1) (defconst e 1) (+ 1 1)",
      "t.el",
    );
    interpreter.defineFunction({ name: "f", doc: "F.", parameters: [], run: () => 1 });
    interpreter.defineVariable({ name: "g", doc: "G.", value: 1 });
    expect(changes).toBe(7);
  });

  it("calls a function object or a name", async () => {
    const interpreter = createInterpreter();
    await interpreter.evaluateSource("(defun add (a b) (+ a b))", "t.el");
    expect(await interpreter.call("add", [1, 2])).toBe(3);
    const add = interpreter.functionNamed("add");
    expect(add?.name).toBe("add");
    expect(await interpreter.call(add!, [3, 4])).toBe(7);
    expect(await interpreter.call("list", [intern("a")])).toEqual(
      await interpreter.evaluateSource("'(a)", "t.el"),
    );
  });
});
