import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineDiagramCommands } from "./commands";
import { spanKey, type Definition, type Diagram, type Step, type UnreadableText } from "./diagram";
import { DiagramController, openDiagram } from "./diagram-controller.svelte";
import { fakeEditor, type FakeEditor } from "./fake-editor.svelte";
import { describeDiagramsOf } from "./file-status";
import { nameFromWords } from "./names";
import type { DiagramStyle } from "./style";
import { slotsOf } from "./walk";

const PROGRAM = `(defcommand greet ()
  "Say hello."
  (message "hello")
  (save))
`;

let fake: FakeEditor;
let controller: DiagramController;

function draw(source: string, style: DiagramStyle = "flow"): void {
  fake = fakeEditor(source);
  fake.styles.saved = style;
  defineDiagramCommands(fake.editor, fake.styles);
  for (const name of ["beep", "ding"])
    fake.editor.lisp.defineFunction({
      name,
      doc: "Make a sound.",
      parameters: [],
      run: () => null,
    });
  fake.editor.lisp.defineFunction({
    name: "say",
    doc: "Say a text.",
    parameters: [{ name: "text", kind: "string" }],
    run: (value) => value,
  });
  controller = new DiagramController(fake.editor, fake.buffer);
}

function diagram(): Diagram {
  return controller.projection.diagram;
}

function definitionNamed(name: string): Definition {
  return diagram().definitions.find((each) => each.name.text === name)!;
}

function stepNamed(head: string): Step {
  const found = everyStep().find((step) => step.head === head);
  if (!found) throw new Error(`no step ${head}`);
  return found;
}

function everyStep(): Step[] {
  const inside = (step: Step): Step[] => [
    step,
    ...slotsOf(step).flatMap((slot) => (slot.call ? inside(slot.call) : [])),
    ...step.sections.flatMap((section) => section.body.steps.flatMap(inside)),
  ];
  return diagram()
    .items.flatMap((item) => {
      if (item.type === "step") return [item.step];
      return item.type === "definition" ? item.definition.body.steps : [];
    })
    .flatMap(inside);
}

function brokenPart(): UnreadableText {
  const item = diagram().items.find((each) => each.type === "unreadable");
  if (item?.type !== "unreadable") throw new Error("every part reads");
  return item.part;
}

function addTo(selected: Step | Definition | undefined): Promise<void> {
  controller.select(selected);
  return controller.add();
}

function prompts(): string[] {
  return vi.mocked(fake.editor.minibuffer.read).mock.calls.map(([{ prompt }]) => prompt);
}

async function rowsOffered(): Promise<(string | undefined)[]> {
  const [request] = vi.mocked(fake.editor.minibuffer.read).mock.calls.at(-1)!;
  const rows = await request.completion!("");
  return rows.map(({ label, value }) => label ?? value);
}

function selectedText(): string | undefined {
  const { selection } = controller;
  switch (selection?.kind) {
    case "step":
      return selection.step.text;
    case "definition":
      return selection.definition.name.text;
    case "unreadable":
      return selection.part.text;
  }
}

describe("an edit whose question was open while the buffer changed", () => {
  const edits: [string, string[], () => Promise<void>][] = [
    ["edit a step", ['(message "bye")'], () => controller.editStep(stepNamed("message"))],
    ["edit a slot", ["bye"], () => controller.editSlot(stepNamed("message").slots[0]!)],
    ["add a step", ["beep"], () => controller.addStepAt(definitionNamed("greet").body, 1)],
    ["add a line", ["beep"], () => addTo(undefined)],
    ["add below a step", ["beep"], () => addTo(stepNamed("message"))],
    ["add a command", ["defcommand", "wave"], () => addTo(undefined)],
    ["rename", ["wave"], () => controller.rename(definitionNamed("greet"))],
    ["edit the description", ["Wave."], () => controller.editDoc(definitionNamed("greet"))],
    [
      "add a parameter",
      ["who", "string", "Who: "],
      () => controller.addParameter(definitionNamed("greet")),
    ],
  ];

  it.each(edits)("writes nothing when it would %s", async (_name, answers, edit) => {
    draw(PROGRAM);
    fake.whileAsking = () => {
      fake.text.replace(0, 0, ";; edited\n");
      fake.whileAsking = () => {};
    };
    fake.answers.push(...answers);
    await expect(edit()).rejects.toMatchObject({
      condition: "user-error",
      message: "The buffer changed, try again",
    });
    expect(fake.text.text()).toBe(";; edited\n" + PROGRAM);
  });

  it("writes when the buffer stayed the same", async () => {
    draw(PROGRAM);
    fake.answers.push('(message "bye")');
    await controller.editStep(stepNamed("message"));
    expect(fake.text.text()).toBe(PROGRAM.replace('"hello"', '"bye"'));
  });
});

describe("one edit", () => {
  it("is taken back by one undo", () => {
    draw("(defun f ()\n  (a)\n  (b))");
    controller.moveStep(stepNamed("a"), 1);
    controller.moveStep(stepNamed("a"), -1);
    controller.wrapInWhen(stepNamed("a"));
    fake.text.undo();
    expect(fake.text.text()).toBe("(defun f ()\n  (a)\n  (b))");
    fake.text.undo();
    expect(fake.text.text()).toBe("(defun f ()\n  (b)\n  (a))");
  });

  it("is refused in a buffer that is read only", () => {
    draw("(a)\n(b)");
    fake.buffer.readOnly = true;
    expect(() => controller.deletePart(stepNamed("a"))).toThrow("read-only");
    expect(fake.text.text()).toBe("(a)\n(b)");
  });
});

describe("the value of a slot", () => {
  it("is asked with the words it holds", async () => {
    draw('(say "hi \\"you\\"")');
    fake.answers.push("bye");
    await controller.editSlot(stepNamed("say").slots[0]!);
    expect(fake.editor.minibuffer.read).toHaveBeenCalledWith({
      prompt: "Text: ",
      initial: 'hi "you"',
    });
    expect(fake.text.text()).toBe('(say "bye")');
  });

  it("is one expression", async () => {
    draw("(a (b))");
    fake.answers.push("(c) (d)", "(c) ; why");
    const { slots } = stepNamed("a");
    await expect(controller.editSlot(slots[0]!)).rejects.toThrow("Write one expression");
    await controller.editSlot(slots[0]!);
    expect(fake.text.text()).toBe("(a (c))");
  });
});

describe("the steps of the tree", () => {
  beforeEach(() => draw("(defun f ()\n  (setq x (ignore-errors (a) (b))))", "tree"));

  it("reach the steps inside a call in a slot", () => {
    controller.select(stepNamed("a"));
    expect(controller.selectedStep?.head).toBe("a");
    controller.moveStep(stepNamed("a"), 1);
    expect(controller.selectedStep?.head).toBe("a");
  });

  it("leave out the steps under a folded row", () => {
    controller.toggleFold(spanKey(stepNamed("setq")));
    expect(controller.steps.map((step) => step.head)).toEqual(["setq"]);
  });
});

describe("adding below a step", () => {
  it("goes into the body that holds the step", async () => {
    draw("(defun f ()\n  (a)\n  (when t (b)))", "blocks");
    fake.answers.push("beep", "ding");
    await addTo(stepNamed("a"));
    await addTo(stepNamed("b"));
    expect(fake.text.text()).toBe("(defun f ()\n  (a)\n  (beep)\n  (when t (b) (ding)))");
    expect(prompts()).toEqual(["Add below a: ", "Add below b: "]);
  });

  it("offers a new command alone for an opened call block", async () => {
    draw("(defun f ()\n  (say (a (b (c (d 1))))))", "blocks");
    fake.answers.push("defcommand", "Wave");
    await addTo(stepNamed("d"));
    expect(prompts()).toEqual(["Add to the file: ", "Name: "]);
    expect(definitionNamed("wave")).toBeDefined();
  });

  it("offers a new command alone in a body at its limit", async () => {
    draw("(defun f (x)\n  (if x (a) (b)))", "blocks");
    fake.answers.push("defcommand", "Wave");
    await addTo(stepNamed("a"));
    const [request] = vi.mocked(fake.editor.minibuffer.read).mock.calls[0]!;
    expect(request.prompt).toBe("Add to the file: ");
    expect((await request.completion!("")).map(({ label }) => label)).toEqual(["New command"]);
    expect(fake.text.text()).toBe("(defun f (x)\n  (if x (a) (b)))\n\n(defcommand wave ())\n");
  });

  it("is offered again in a part of one step once its step is deleted", async () => {
    draw('(defun f (ready)\n  (if ready (ding) (message "no")))', "blocks");
    controller.deletePart(stepNamed("ding"));
    const [empty] = stepNamed("if").sections!;
    expect(empty!.body.steps).toEqual([]);
    fake.answers.push("beep");
    await controller.addStepAt(empty!.body, 0);
    expect(fake.text.text()).toBe('(defun f (ready)\n  (if ready (beep) (message "no")))');
    expect(selectedText()).toBe("(beep)");
  });

  it("writes after a step outside any command, and changes no command", async () => {
    draw("(setq fill-column 80)\n\n(defcommand greet ()\n  (beep))\n");
    fake.answers.push("ding");
    await addTo(stepNamed("setq"));
    expect(fake.text.text()).toBe(
      "(setq fill-column 80)\n\n(ding)\n\n(defcommand greet ()\n  (beep))\n",
    );
    expect(selectedText()).toBe("(ding)");
  });
});

describe("what Add asks", () => {
  const TWO = "(defun one ()\n  (a)\n  (b))\n\n(defun two ()\n  (c))\n";

  it("adds below the selected step", async () => {
    draw(TWO);
    fake.answers.push("beep");
    await addTo(stepNamed("a"));
    expect(fake.text.text()).toBe(TWO.replace("(a)", "(a)\n  (beep)"));
  });

  it("adds at the end of the selected command", async () => {
    draw(TWO);
    fake.answers.push("beep");
    await addTo(definitionNamed("one"));
    expect(fake.text.text()).toBe(TWO.replace("(b)", "(b)\n  (beep)"));
    expect(selectedText()).toBe("(beep)");
  });

  it("adds at the end of the file with nothing selected", async () => {
    draw(TWO);
    fake.answers.push("beep");
    await addTo(undefined);
    expect(fake.text.text()).toBe(`${TWO}\n(beep)\n`);
    expect(prompts()).toEqual(["Add to the file: "]);
  });

  it("shows the new step where its command was folded", async () => {
    draw(TWO, "tree");
    controller.toggleFold(spanKey(definitionNamed("one")));
    controller.toggleFold(spanKey(definitionNamed("two")));
    fake.answers.push("beep");
    await addTo(definitionNamed("one"));
    expect(controller.steps.map(({ head }) => head)).toEqual(["a", "b", "beep"]);
    expect(selectedText()).toBe("(beep)");
  });

  it.each([
    ["the name of a command as words", "(defcommand free-memory ())", "Free memory"],
    ["the name of a function", "(defun free-memory ())", "free-memory"],
  ])("names %s", async (_what, source, title) => {
    draw(source);
    fake.answers.push("beep");
    await addTo(definitionNamed("free-memory"));
    expect(prompts()).toEqual([`Add to ${title}: `]);
  });

  it("names the step whose part it adds to", async () => {
    draw("(defun f ()\n  (when t\n    (a)))");
    fake.answers.push("beep");
    await controller.addStepAt(stepNamed("when").sections[0]!.body, 1);
    expect(prompts()).toEqual(["Add to when: "]);
    expect(fake.text.text()).toBe("(defun f ()\n  (when t\n    (a)\n    (beep)))");
  });

  it.each([
    ["nothing", () => undefined, ["New command", "beep"]],
    ["a loose step", () => stepNamed("loose"), ["New command", "beep"]],
    ["a command", () => definitionNamed("f"), ["Only when…", "Either… or…", "New command", "beep"]],
    ["a step", () => stepNamed("a"), ["Only when…", "Either… or…", "New command", "beep"]],
  ])("offers the rows of the place with %s selected", async (_what, selected, rows) => {
    draw("(loose)\n(defun f ()\n  (when t (a)))");
    fake.answers.push("beep");
    await addTo(selected());
    const offered = await rowsOffered();
    expect(offered.filter((row) => rows.includes(row!))).toEqual(rows);
    expect(offered.slice(0, rows.length - 1)).toEqual(rows.slice(0, -1));
  });

  it("writes an empty Only when… and an empty Either… or…", async () => {
    draw("(defun f ()\n  (a))");
    fake.answers.push("when", "if");
    await addTo(stepNamed("a"));
    expect(selectedText()).toBe("(when t)");
    await addTo(stepNamed("a"));
    expect(selectedText()).toBe("(if t nil)");
    expect(fake.text.text()).toBe("(defun f ()\n  (a)\n  (if t nil)\n  (when t))");
  });

  it("fills both parts of an empty Either… or…", async () => {
    draw("(defun f ()\n  (if t nil))");
    const part = (index: number) => stepNamed("if").sections[index]!.body;
    fake.answers.push("beep", "ding");
    await controller.addStepAt(part(0), part(0).steps.length);
    await controller.addStepAt(part(1), part(1).steps.length);
    expect(fake.text.text()).toBe("(defun f ()\n  (if t (beep) (ding)))");
  });
});

describe("a new command", () => {
  const GREET = `(defcommand greet ()\n  (beep))\n`;

  it.each([
    ["nothing", () => undefined],
    ["a command", () => definitionNamed("greet")],
    ["a step", () => stepNamed("beep")],
  ])(
    "goes to the end of the file with %s selected, and stands selected",
    async (_what, selected) => {
      draw(GREET);
      fake.answers.push("defcommand", " Free memory ");
      await addTo(selected());
      expect(fake.text.text()).toBe(`${GREET}\n(defcommand free-memory ())\n`);
      expect(selectedText()).toBe("free-memory");
      expect(prompts().at(-1)).toBe("Name: ");
    },
  );

  it.each([
    ["Greet", "This file already has Greet"],
    ["---", "A name needs a letter or a digit"],
    ["", "A name needs a letter or a digit"],
    ["123", "123 cannot be a name"],
    ["T", "t cannot be a name"],
    ["Ding", "ding is already a command of the app"],
  ])("is refused when it is called %j", async (words, refusal) => {
    draw(GREET);
    fake.answers.push("defcommand", words);
    await expect(addTo(undefined)).rejects.toMatchObject({
      condition: "user-error",
      message: refusal,
    });
    expect(fake.text.text()).toBe(GREET);
  });

  it("New command writes no label", async () => {
    draw("");
    fake.answers.push("defcommand", "Disk space");
    await addTo(undefined);
    expect(fake.text.text()).toBe("(defcommand disk-space ())\n");
  });

  it("New command refuses a name the app has", async () => {
    draw(GREET);
    fake.editor.lisp.defineFunction({
      name: "open-file",
      doc: "",
      parameters: [],
      interactive: true,
      run: () => null,
    });
    fake.editor.lisp.acceptFormerName(nameFromWords("Find file"), "open-file");
    for (const words of ["Open file", "Find file"]) {
      fake.answers.push("defcommand", words);
      await expect(addTo(undefined)).rejects.toThrow("Open file is already a command of the app");
    }
    expect(fake.text.text()).toBe(GREET);
  });

  it("New command names a function of this file as Lisp writes it", async () => {
    draw("(defun last-word ())\n");
    fake.answers.push("defcommand", "Last word");
    await expect(addTo(undefined)).rejects.toThrow("This file already has last-word");
  });

  it("may have the name an earlier load of this file made", async () => {
    draw("");
    Object.assign(fake.buffer, { path: "/home/me/mine.lisp" });
    await fake.editor.lisp.evaluateSource("(defcommand wave () nil)", "mine.lisp");
    await fake.editor.lisp.evaluateSource("(defcommand shout () nil)", "other.lisp");
    fake.answers.push("defcommand", "Wave", "defcommand", "Shout");
    await addTo(undefined);
    expect(definitionNamed("wave")).toBeDefined();
    await expect(addTo(undefined)).rejects.toThrow("Shout is already a command of the app");
  });
});

describe("the key row line of a command", () => {
  const LINE = "(add-to-list 'touch-row 'greet)";

  function drawAnInitFile(source: string): void {
    draw(source);
    describeDiagramsOf(fake.editor, "diagram-mode", {
      status: () => ({ words: "Saved", tone: "plain" }),
      example: () => undefined,
    });
  }

  it("is written at the end of the file and taken out again, with the command still selected", () => {
    drawAnInitFile(PROGRAM);
    controller.select(definitionNamed("greet"));
    controller.toggleKeyRow(definitionNamed("greet"));
    expect(fake.text.text()).toBe(`${PROGRAM}\n${LINE}\n`);
    expect(controller.isOnTheKeyRow(definitionNamed("greet"))).toBe(true);
    expect(selectedText()).toBe("greet");
    controller.toggleKeyRow(definitionNamed("greet"));
    expect(fake.text.text()).toBe(PROGRAM);
    expect(controller.isOnTheKeyRow(definitionNamed("greet"))).toBe(false);
    expect(selectedText()).toBe("greet");
  });

  it("is for the commands of a file that is loaded alone", () => {
    draw(`${PROGRAM}(defun helper ())\n${LINE}\n`);
    expect(controller.canStandOnTheKeyRow(definitionNamed("greet"))).toBe(false);
    expect(controller.isOnTheKeyRow(definitionNamed("greet"))).toBe(false);
    drawAnInitFile(`${PROGRAM}(defun helper ())\n${LINE}\n`);
    expect(controller.canStandOnTheKeyRow(definitionNamed("greet"))).toBe(true);
    expect(controller.canStandOnTheKeyRow(definitionNamed("helper"))).toBe(false);
  });

  it("goes with its deleted command, and comes back with it in one Undo", () => {
    const source = `${PROGRAM}\n(beep)\n\n${LINE}\n`;
    drawAnInitFile(source);
    controller.deletePart(definitionNamed("greet"));
    expect(fake.text.text()).toBe("(beep)\n");
    fake.text.undo();
    expect(fake.text.text()).toBe(source);
  });

  it.each([
    ["a function of the init file", drawAnInitFile, "defun"],
    ["a command of any other file", draw, "defcommand"],
  ])("stays when the deleted part is %s", (_what, show, head) => {
    show(`(${head} greet ()\n  (beep))\n\n${LINE}\n`);
    controller.deletePart(definitionNamed("greet"));
    expect(fake.text.text()).toBe(`${LINE}\n`);
  });

  it("stays while the file still defines the command", () => {
    drawAnInitFile(`${PROGRAM}\n${PROGRAM}\n${LINE}\n`);
    controller.deletePart(definitionNamed("greet"));
    expect(fake.text.text()).toBe(`${PROGRAM}\n${LINE}\n`);
  });
});

describe("a new step", () => {
  it("is picked from a list that refuses every other text", async () => {
    draw("(defun own (sound) nil)\n");
    fake.answers.push("own", "'ding");
    await addTo(undefined);
    const [request] = vi.mocked(fake.editor.minibuffer.read).mock.calls[0]!;
    expect(request).toMatchObject({ prompt: "Add to the file: ", requireMatch: true });
    const offered = await request.completion!("own");
    expect(offered).toContainEqual({ value: "own", label: "own", detail: "This file" });
  });

  it("has each value asked by its kind", async () => {
    draw("(defcommand f ()\n  (beep))");
    fake.answers.push("say");
    fake.values.push('say "hi"');
    await addTo(definitionNamed("f"));
    expect(fake.editor.readParameter).toHaveBeenCalledWith({ name: "text", kind: "string" });
    expect(fake.text.text()).toBe('(defcommand f ()\n  (beep)\n  (say "say \\"hi\\""))');
  });
});

describe("what the file defines", () => {
  it("is drawn with the parameters of its text, not with those that were loaded", async () => {
    draw("(defun shout (words) nil)\n(shout 1)");
    await fake.editor.lisp.evaluateSource(fake.text.text(), "test");
    expect(labels()).toEqual(["words"]);
    const list = definitionNamed("shout").parameterList;
    fake.text.replace(list.start, list.end, "(louder)");
    expect(labels()).toEqual(["louder"]);
  });

  function labels(): (string | undefined)[] {
    return stepNamed("shout").slots.map((slot) => slot.parameter?.name ?? slot.label);
  }
});

describe("the folds through an edit", () => {
  it("stay on their rows when a step is added above them", async () => {
    draw("(defun first ()\n  (a))\n\n(defun second ()\n  (b))", "tree");
    controller.toggleFold(spanKey(definitionNamed("second")));
    fake.answers.push("beep");
    await addTo(definitionNamed("first"));
    expect(fake.text.text()).toBe("(defun first ()\n  (a)\n  (beep))\n\n(defun second ()\n  (b))");
    expect(controller.folded).toEqual({ [spanKey(definitionNamed("second"))]: true });
  });
});

describe("a part that does not read", () => {
  const BROKEN = "(defun first ()\n  (a)\n\n(defun second ()\n  (b))\n";

  it("is closed where it ends, and what it became is selected", () => {
    draw(BROKEN);
    controller.select(brokenPart());
    controller.closeBrackets(brokenPart());
    expect(fake.text.text()).toBe("(defun first ()\n  (a))\n\n(defun second ()\n  (b))\n");
    expect(selectedText()).toBe("first");
  });

  it("is replaced by the text written for it", async () => {
    draw('(message "hi)');
    fake.answers.push('(message "hi")');
    await controller.editUnreadable(brokenPart());
    expect(fake.text.text()).toBe('(message "hi")');
  });

  it("stays as it is when the text written for it does not read", async () => {
    draw("(a");
    fake.answers.push("(b");
    await expect(controller.editUnreadable(brokenPart())).rejects.toThrow("Missing )");
    expect(fake.text.text()).toBe("(a");
  });

  it("is deleted without the forms around it", () => {
    draw("(a)\n\n(b\n\n(c)\n");
    controller.select(brokenPart());
    controller.deletePart(brokenPart());
    expect(fake.text.text()).toBe("(a)\n\n(c)\n");
    expect(controller.selection).toBeUndefined();
  });

  it("leaves the other definitions to edit", async () => {
    draw(BROKEN);
    fake.answers.push("beep");
    await addTo(definitionNamed("second"));
    expect(fake.text.text()).toBe("(defun first ()\n  (a)\n\n(defun second ()\n  (b)\n  (beep))\n");
  });

  it("does not take in a new command", async () => {
    draw("(");
    fake.answers.push("defcommand", "greet");
    await addTo(undefined);
    expect(diagram().definitions.map((each) => each.name.text)).toEqual(["greet"]);
    expect(brokenPart().text).toBe("(");
    expect(selectedText()).toBe("greet");
  });

  it.each([
    ["1 )2", "1 2"],
    ["1)2", "1 2"],
    ["(a) )(b)", "(a)(b)"],
  ])("joins no two words when it is deleted from %j", (source, after) => {
    draw(source);
    controller.deletePart(brokenPart());
    expect(fake.text.text()).toBe(after);
  });

  it("is replaced by more than one expression", async () => {
    draw("(a)\n(b (c)");
    fake.answers.push("(b) (c)");
    await controller.editUnreadable(brokenPart());
    expect(fake.text.text()).toBe("(a)\n(b) (c)");
  });

  it("keeps the selected step selected when it is deleted", () => {
    draw("(aa\n(b)\n(c)");
    controller.select(controller.steps[0]);
    controller.deletePart(brokenPart());
    expect(controller.selectedStep?.text).toBe("(b)");
  });

  it("keeps its comment to itself when the step after it is deleted", () => {
    draw("(a ; why\n(b) (c)\n");
    controller.deletePart(controller.steps[0]!);
    expect(fake.text.text()).toBe("(a ; why\n (c)\n");
  });

  it("is a border for the steps around it", () => {
    draw("(a)\n(b\n(c)\n(d)");
    const [a, c] = controller.steps as [Step, Step];
    expect(controller.canMove(a, 1)).toBe(false);
    expect(controller.canMove(c, -1)).toBe(false);
    expect(controller.canMove(c, 1)).toBe(true);
    controller.moveStep(a, 1);
    expect(fake.text.text()).toBe("(a)\n(b\n(c)\n(d)");
  });

  it.each([
    ["new command", "'", ["defcommand", "wave"]],
    ["new line", "'", ["beep"]],
    ["new line", "(beep)\n'", ["beep"]],
  ])("refuses a %s that %j would take in", async (_what, source, answers) => {
    draw(source);
    fake.answers.push(...answers);
    const line = source.split("\n").length;
    await expect(addTo(undefined)).rejects.toThrow(
      `Repair line ${line} first: ${brokenPart().message}`,
    );
    expect(fake.text.text()).toBe(source);
  });

  it.each([
    ["step", "say", () => addTo(definitionNamed("b"))],
    ["description", "(words)", () => controller.editDoc(definitionNamed("b"))],
  ])("refuses a %s that its open quote would take in", async (_what, answer, write) => {
    const source = '(defcommand a ()\n  (say "ls))\n\n(defcommand b ()\n  (beep))\n';
    draw(source);
    fake.answers.push(answer);
    fake.values.push("");
    await expect(write()).rejects.toThrow("Repair line 2 first: ");
    expect(fake.text.text()).toBe(source);
  });

  it("lets a new command in below an open quote", async () => {
    draw('"abc');
    fake.answers.push("defcommand", "wave");
    await addTo(undefined);
    expect(fake.text.text()).toBe('"abc\n\n(defcommand wave ())\n');
    expect(definitionNamed("wave")).toBeDefined();
    expect(brokenPart().start).toBe(0);
  });

  it("lets a step in below it that leaves it as it is", async () => {
    draw('(defcommand a ()\n  (say "ls))\n\n(defcommand b ()\n  (beep))\n');
    fake.answers.push("ding");
    await addTo(definitionNamed("b"));
    expect(fake.text.text()).toContain("(beep)\n  (ding))");
  });

  it("shows its text with the cursor on what is wrong", () => {
    draw("(defun f ()\n  (oops");
    controller.showTextOf(brokenPart());
    expect(fake.text.point).toBe("(defun f ()\n  ".length);
    expect([fake.buffer.view, fake.buffer.mode]).toEqual(["text", "lisp-mode"]);
  });
});

describe("the selection and the cursor", () => {
  const SOURCE = `;; mine
(defun f ()
  (when (ready)
    (a)))

(beep)

(defun g ()
  (b
`;

  it.each([
    ["(a)", "(a)"],
    ["    (a)", "(a)"],
    ["(when", "(when (ready)\n    (a))"],
    ["(ready)", "(when (ready)\n    (a))"],
    ["f ()", "f"],
    ["(beep)", "(beep)"],
    ["(b\n", "(defun g ()\n  (b"],
    [";; mine", undefined],
  ])("selects what holds a cursor on %j", (words, selected) => {
    draw(SOURCE);
    fake.text.moveTo(SOURCE.indexOf(words));
    expect(openDiagram(fake.editor, fake.buffer)).toBe(true);
    controller.selectWhatHoldsTheCursor();
    expect(selectedText()).toBe(selected);
  });

  it("puts the cursor on what was selected", () => {
    draw(SOURCE);
    controller.select(stepNamed("a"));
    controller.showText();
    expect(fake.text.point).toBe(SOURCE.indexOf("(a)"));
    expect([fake.buffer.view, fake.buffer.mode]).toEqual(["text", "lisp-mode"]);
  });

  it("leaves the cursor where it was with nothing selected", () => {
    draw(SOURCE);
    fake.text.moveTo(3);
    controller.showText();
    expect(fake.text.point).toBe(3);
  });

  it("lets go of what is tapped again", () => {
    draw(SOURCE);
    controller.toggleSelected(definitionNamed("f"));
    expect(selectedText()).toBe("f");
    controller.toggleSelected(definitionNamed("f"));
    expect(selectedText()).toBeUndefined();
  });

  it("goes on from a selected command to the steps after and before it", () => {
    draw("(a)\n(defun f ()\n  (b))\n(c)");
    controller.select(definitionNamed("f"));
    controller.selectNext(1);
    expect(selectedText()).toBe("(b)");
    controller.select(definitionNamed("f"));
    controller.selectNext(-1);
    expect(selectedText()).toBe("(a)");
  });
});

describe("a command", () => {
  it("stays as it is when Rename keeps its words", async () => {
    draw(PROGRAM);
    fake.answers.push("Greet");
    await controller.rename(definitionNamed("greet"));
    expect(fake.text.text()).toBe(PROGRAM);
    const [request] = vi.mocked(fake.editor.minibuffer.read).mock.calls[0]!;
    expect(request).toMatchObject({ prompt: "Rename to: ", initial: "Greet" });
  });

  it("Rename writes the new name on the definition, its key-row line and its key line", async () => {
    draw(`(defcommand disk-space ()
  (shell-run "df -h"))
(add-to-list 'touch-row 'disk-space)
(define-key ctl-x-map "j" 'disk-space)
`);
    fake.answers.push("Free space");
    await controller.rename(definitionNamed("disk-space"));
    expect(fake.text.text().match(/free-space/g)).toHaveLength(3);
    expect(fake.text.text()).not.toContain("disk-space");
  });

  it.each([
    ["Greet", "Say hi"],
    ["Hi!", "Hi!"],
  ])("Rename turns the button text %s into %s", async (before, after) => {
    draw(`(defcommand greet ()\n  :label "${before}"\n  (beep))\n`);
    fake.answers.push("Say hi");
    await controller.rename(definitionNamed("greet"));
    expect(fake.text.text()).toBe(`(defcommand say-hi ()\n  :label "${after}"\n  (beep))\n`);
  });

  it("Rename names the lines of a part that does not read and holds the old name", async () => {
    draw(`${PROGRAM}(define-key ctl-x-map "j" 'greet\n`);
    fake.answers.push("Wave");
    await controller.rename(definitionNamed("greet"));
    expect(fake.messages).toEqual(["greet still stands on line 5"]);
  });

  it("Rename refuses a name the file or the app has", async () => {
    draw(`${PROGRAM}(defcommand wave ())\n`);
    const before = fake.text.text();
    fake.answers.push("Wave", "Show as text");
    await expect(controller.rename(definitionNamed("greet"))).rejects.toThrow(
      "This file already has Wave",
    );
    await expect(controller.rename(definitionNamed("greet"))).rejects.toThrow(
      "Show as text is already a command of the app",
    );
    expect(fake.text.text()).toBe(before);
  });

  it("is deleted with the comments inside it", () => {
    draw(`(beep)\n\n${PROGRAM.replace("  (save", "  ; now\n  (save")}\n(ding)\n`);
    controller.select(definitionNamed("greet"));
    controller.deletePart(definitionNamed("greet"));
    expect(fake.text.text()).toBe("(beep)\n\n(ding)\n");
    expect(controller.selection).toBeUndefined();
  });
});

describe("a text of several lines", () => {
  const SPREAD = "(defun f ()\n  (when t\n    (a)))";

  it("is no answer for a prompt of one line", async () => {
    draw(SPREAD);
    await expect(controller.editStep(stepNamed("when"))).rejects.toThrow(
      "This has more than one line, change it in the text",
    );
    expect(fake.editor.minibuffer.read).not.toHaveBeenCalled();
  });

  it("keeps its lines when it is the value of a slot", async () => {
    draw('(say "one\ntwo \\\\ three")');
    fake.answers.push("one\\ntwo \\\\ four");
    await controller.editSlot(stepNamed("say").slots[0]!);
    expect(fake.editor.minibuffer.read).toHaveBeenCalledWith({
      prompt: "Text: ",
      initial: "one\\ntwo \\\\ three",
    });
    expect(fake.text.text()).toBe('(say "one\ntwo \\\\ four")');
  });

  it("keeps its lines when it is a doc", async () => {
    draw('(defun f ()\n  "Switch.\nAsks first."\n  (a))');
    fake.answers.push("Switch now.\\nAsks first.");
    await controller.editDoc(definitionNamed("f"));
    expect(definitionNamed("f").doc?.text).toBe("Switch now.\nAsks first.");
  });
});

describe("an expression in a slot", () => {
  it.each([
    ["(say name)", "name"],
    ["(say (upcase name))", "(upcase name)"],
  ])("is asked as it is written in %s", async (source, written) => {
    draw(source);
    fake.answers.push("(downcase name)");
    await controller.editSlot(stepNamed("say").slots[0]!);
    expect(fake.editor.minibuffer.read).toHaveBeenCalledWith({
      prompt: "Text: ",
      initial: written,
    });
    expect(fake.text.text()).toBe("(say (downcase name))");
  });

  it("is asked by its kind where nil stands for no value", async () => {
    draw("(say nil)");
    fake.values.push("hi");
    await controller.editSlot(stepNamed("say").slots[0]!);
    expect(fake.text.text()).toBe('(say "hi")');
  });

  it("leaves nil when it is deleted", () => {
    draw("(say (a))\n(setq x (b))");
    controller.deletePart(stepNamed("a"));
    controller.deletePart(stepNamed("b"));
    expect(fake.text.text()).toBe("(say nil)\n(setq x nil)");
  });
});

describe("what stands close together", () => {
  it("is not joined by a new value", async () => {
    draw("(if(ready)1 2)");
    fake.answers.push("t");
    await controller.editSlot(stepNamed("if").sections[0]!.slots[0]!);
    expect(fake.text.text()).toBe("(if t 1 2)");
  });

  it("is not joined by a move", () => {
    draw("(progn(a)b)");
    controller.moveStep(stepNamed("a"), 1);
    expect(fake.text.text()).toBe("(progn b (a))");
  });
});

describe("a name", () => {
  it.each(["12", "nil", "t", ":key", "&rest", "a,b", "a`b", "[a]", "'a", "two words", ""])(
    "is not %j",
    async (name) => {
      const source = "(defun greet () nil)\n";
      draw(source);
      fake.answers.push(name, name);
      const greet = definitionNamed("greet");
      await expect(controller.rename(greet)).rejects.toThrow("A name is one word");
      await expect(controller.addParameter(greet)).rejects.toThrow("A parameter name is one word");
      expect(fake.text.text()).toBe(source);
    },
  );
});

describe("a renamed function", () => {
  const FUNCTION = `(defun greet ()\n  "Say hello."\n  (beep))\n`;

  it("is named with the lines that still hold its old name", async () => {
    draw(`${FUNCTION}(greet)\n(add-to-list 'touch-row 'greet)\n(say "greet")\n`);
    fake.answers.push("wave");
    await controller.rename(definitionNamed("greet"));
    expect(fake.text.text()).toContain("(defun wave ()");
    expect(fake.messages).toEqual(["greet still stands on line 4, 5"]);
  });

  it("is renamed without a word when nothing else names it", async () => {
    draw(FUNCTION);
    fake.answers.push("wave");
    await controller.rename(definitionNamed("greet"));
    expect(fake.messages).toEqual([]);
  });
});

describe("a parameter that offers choices", () => {
  it("asks for them", async () => {
    draw("(defcommand f ()\n  (a))");
    fake.answers.push("color", "choice", "", "red, dark blue,");
    await controller.addParameter(definitionNamed("f"));
    expect(prompts()).toEqual(["Ask for: ", "Kind: ", "Question: ", "Choices, split by commas: "]);
    expect(fake.text.text()).toBe(
      '(defcommand f ((color choice "Color: " "red" "dark blue"))\n  (a))',
    );
  });

  it("is not written without one", async () => {
    draw("(defcommand f ()\n  (a))");
    fake.answers.push("color", "choice", "Color: ", " , ");
    await expect(controller.addParameter(definitionNamed("f"))).rejects.toThrow(
      "Write at least one choice",
    );
  });
});

describe("a name defined twice", () => {
  it("is asked with the parameters of the last definition", async () => {
    draw("(defun twice (one two) nil)\n(defun twice (only) nil)\n");
    fake.answers.push("twice");
    fake.values.push("1");
    await addTo(undefined);
    expect(fake.text.text()).toMatch(/\n\(twice 1\)\n$/);
  });
});

describe("a fold", () => {
  it("moves with its step", () => {
    draw("(defun f ()\n  (let () (a))\n  (when t (b))\n  (c))", "tree");
    controller.toggleFold(spanKey(stepNamed("let")));
    controller.moveStep(stepNamed("let"), 1);
    expect(controller.folded).toEqual({ [spanKey(stepNamed("let"))]: true });
    controller.moveStep(stepNamed("let"), -1);
    expect(controller.folded).toEqual({ [spanKey(stepNamed("let"))]: true });
  });
});
