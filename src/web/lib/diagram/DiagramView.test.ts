import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineDiagramCommands } from "./commands";
import DiagramView from "./DiagramView.svelte";
import { fakeEditor, type FakeEditor } from "./fake-editor.svelte";
import { describeDiagramsOf, type FileStatus } from "./file-status";
import { DIAGRAM_STYLES, type DiagramStyle } from "./style";

const PROGRAM = `(defcommand greet ()
  "Say hello."
  (save)
  (when (buffer-modified-p)
    (message "hello")))
`;

function setUp(source = PROGRAM, style?: DiagramStyle): FakeEditor {
  const fake = fakeEditor(source);
  fake.styles.saved = style;
  return drawWith(fake);
}

function drawWith(fake: FakeEditor): FakeEditor {
  fake.editor.lisp.defineFunction({
    name: "say",
    doc: "Say a text.",
    parameters: [{ name: "text", kind: "string" }],
    run: (value) => value,
  });
  defineDiagramCommands(fake.editor, fake.styles);
  render(DiagramView, { editor: fake.editor, buffer: fake.buffer });
  return fake;
}

function describeTheFileOf(
  fake: FakeEditor,
  status: () => FileStatus,
  example?: { button: string; text: string },
): void {
  describeDiagramsOf(fake.editor, "diagram-mode", { status, example: () => example });
}

function heads(): (string | null)[] {
  return screen.getAllByTestId("step").map((step) => step.getAttribute("data-step"));
}

function titleOf(step: HTMLElement): HTMLElement {
  return step.querySelector<HTMLElement>("button[aria-pressed]")!;
}

describe("the diagram view", () => {
  afterEach(cleanup);

  it("draws the steps of a definition", () => {
    setUp();
    expect(screen.getByRole("heading", { name: "Greet defcommand" })).toBeTruthy();
    expect(heads()).toEqual(["save", "when", "message"]);
    expect(screen.getAllByTestId("slot").map((slot) => slot.textContent?.trim())).toEqual([
      "condition (buffer-modified-p)",
      '"hello"',
    ]);
  });

  it("shows the label of a when once", () => {
    setUp();
    const when = screen.getAllByTestId("step").find((step) => step.dataset.step === "when");
    expect(within(when as HTMLElement).getAllByText("when")).toHaveLength(1);
  });

  it("has the key of a command beside its name", () => {
    const fake = fakeEditor(PROGRAM);
    fake.editor.globalMap.bind("C-x j", "greet");
    describeTheFileOf(fake, () => ({ words: "Saved", tone: "plain" }));
    drawWith(fake);
    expect(screen.getByTestId("definition-keys").textContent).toBe("C-x j");
  });

  it("has one Add step at the end of each list of steps", () => {
    setUp();
    expect(screen.getAllByTestId("add-step")).toHaveLength(2);
  });

  it("inserts the chosen call into the text", async () => {
    const fake = setUp();
    fake.answers.push("say");
    fake.values.push("hi there");
    await fireEvent.click(screen.getAllByTestId("add-step").at(-1)!);
    await waitFor(() => expect(heads()).toEqual(["save", "when", "message", "say"]));
    expect(fake.text.text()).toBe(`(defcommand greet ()
  "Say hello."
  (save)
  (when (buffer-modified-p)
    (message "hello"))
  (say "hi there"))
`);
    expect(fake.reported).toEqual([]);
  });

  it("deletes the selected step", async () => {
    const fake = setUp();
    await fireEvent.click(titleOf(screen.getAllByTestId("step")[0]!));
    await fireEvent.click(screen.getByTestId("step-delete"));
    await waitFor(() => expect(heads()).toEqual(["when", "message"]));
    expect(fake.text.text()).not.toContain("save");
  });

  it("removes a parameter by its chip", async () => {
    const fake = setUp("(defcommand shout ((words string))\n  (say words))\n");
    expect(screen.getByTestId("parameter").textContent?.replaceAll(/\s+/g, " ").trim()).toBe(
      "words string ✕",
    );
    await fireEvent.click(screen.getByTestId("parameter"));
    expect(fake.text.text()).toBe("(defcommand shout ()\n  (say words))\n");
  });

  it("carries the style on its root", () => {
    setUp();
    expect(screen.getByTestId("diagram").dataset.style).toBe("flow");
  });

  it("draws the blocks and then the tree as the style cycles", async () => {
    const fake = setUp();
    await fake.editor.lisp.call("switch-diagram-style", []);
    await waitFor(() => expect(screen.getByTestId("diagram").dataset.style).toBe("blocks"));
    const blocks = screen.getByTestId("blocks-items");
    expect(screen.getAllByTestId("definition").map((each) => blocks.contains(each))).toEqual([
      true,
    ]);
    await fake.editor.lisp.call("switch-diagram-style", []);
    await waitFor(() => expect(screen.getByTestId("tree-items")).toBeTruthy());
    expect(screen.queryByTestId("blocks-items")).toBeNull();
    await fake.editor.lisp.call("switch-diagram-style", []);
    await waitFor(() => expect(heads()).toEqual(["save", "when", "message"]));
  });

  it("follows a setq of diagram-style in an evaluation", async () => {
    const fake = setUp();
    await fake.editor.lisp.evaluateSource("(setq diagram-style 'tree)", "test");
    await waitFor(() => expect(screen.getByTestId("tree-items")).toBeTruthy());
    expect(screen.getByTestId("diagram").dataset.style).toBe("tree");
  });

  it("names the slots of a function once it is defined", async () => {
    const fake = setUp("(shout 1)");
    const slot = () => screen.getByTestId("slot").textContent?.trim();
    expect(slot()).toBe("1");
    await fake.editor.lisp.evaluateSource("(defun shout (words) words)", "test");
    await waitFor(() => expect(slot()).toBe("words 1"));
  });

  it("names the slots of a function defined while the diagram was off screen", async () => {
    const fake = setUp("(shout 1)");
    cleanup();
    await fake.editor.lisp.evaluateSource("(defun shout (words) words)", "test");
    render(DiagramView, { editor: fake.editor, buffer: fake.buffer });
    const slot = () => screen.getByTestId("slot").textContent?.trim();
    expect(slot()).toBe("words 1");
    await fake.editor.lisp.evaluateSource("(defun shout (louder) louder)", "test");
    await waitFor(() => expect(slot()).toBe("louder 1"));
  });

  it("leaves Enter to its buttons", () => {
    setUp();
    expect(screen.getAllByTestId("add-step")[0]!.closest("[data-buttons-take-enter]")).toBeTruthy();
    expect(screen.getByTestId("add").closest("[data-buttons-take-enter]")).toBeTruthy();
  });

  it("says how to start an empty file, and starts it", async () => {
    const fake = setUp("");
    expect(screen.getByText("No commands yet. Start with Add.")).toBeTruthy();
    expect(screen.queryByTestId("start-from-example")).toBeNull();
    fake.answers.push("defcommand", "Greet");
    await fireEvent.click(screen.getByTestId("add"));
    await waitFor(() => expect(screen.getByTestId("definition")).toBeTruthy());
    expect(fake.text.text()).toBe("(defcommand greet ())\n");
    expect(screen.queryByText("No commands yet. Start with Add.")).toBeNull();
    expect(screen.getByTestId("rename-definition")).toBeTruthy();
  });
});

describe.each(DIAGRAM_STYLES)("the %s", (style) => {
  afterEach(cleanup);

  it("draws a part that does not read among the ones that do", async () => {
    setUp(`(defun f ()\n  (oops\n\n${PROGRAM}`, style);
    expect(screen.getByTestId("unreadable-text").textContent).toBe("(defun f ()\n  (oops");
    expect(screen.getByTestId("parse-error").textContent).toContain("Line 2");
    expect(screen.getAllByTestId("definition")).toHaveLength(1);
    await fireEvent.click(screen.getByTestId("unreadable"));
    await fireEvent.click(screen.getByTestId("close-brackets"));
    await waitFor(() => expect(screen.queryByTestId("parse-error")).toBeNull());
    expect(screen.getAllByTestId("definition")).toHaveLength(2);
  });

  it("selects a command, a step and a broken part, and lets go on the second tap", async () => {
    setUp(`${PROGRAM}\n(oops`, style);
    const parts: [HTMLElement, string][] = [
      [screen.getByTestId("definition-heading"), "rename-definition"],
      [titleOf(screen.getAllByTestId("step")[0]!), "step-edit"],
      [screen.getByTestId("unreadable"), "close-brackets"],
    ];
    for (const [part, action] of parts) {
      await fireEvent.click(part);
      expect(part.getAttribute("aria-pressed")).toBe("true");
      expect(screen.getByTestId(action)).toBeTruthy();
      await fireEvent.click(part);
      expect(part.getAttribute("aria-pressed")).toBe("false");
      expect(screen.getByText("Tap a command or a step to change it")).toBeTruthy();
    }
  });

  it("clears the last message when a step is selected", async () => {
    const fake = setUp(undefined, style);
    await fireEvent.click(titleOf(screen.getAllByTestId("step")[0]!));
    expect(fake.echoClears).toBe(1);
  });

  it("has the chip On the key row at each command the file puts there", async () => {
    const source = `${PROGRAM}\n(defcommand wave ()\n  (say "hi"))\n\n(add-to-list 'touch-row 'greet)\n`;
    const fake = fakeEditor(source);
    fake.styles.saved = style;
    describeTheFileOf(fake, () => ({ words: "Saved", tone: "plain" }));
    drawWith(fake);
    const chips = screen.getAllByTestId("on-key-row");
    expect(chips).toHaveLength(1);
    expect(within(chips[0]!).getByText("On the key row")).toBeTruthy();
    await fireEvent.click(screen.getAllByTestId("definition-heading")[0]!);
    await fireEvent.click(screen.getByTestId("toggle-key-row"));
    await waitFor(() => expect(screen.queryByTestId("on-key-row")).toBeNull());
  });

  it("has no chip in a file that is never loaded", () => {
    setUp(`${PROGRAM}\n(add-to-list 'touch-row 'greet)\n`, style);
    expect(screen.queryByTestId("on-key-row")).toBeNull();
    expect(screen.queryByTestId("file-status")).toBeNull();
  });

  it("has every action in the bar and none in the drawing", async () => {
    setUp(`${PROGRAM}\n(oops`, style);
    await fireEvent.click(screen.getByTestId("definition-heading"));
    const drawing = within(screen.getByTestId("diagram"));
    for (const name of ["Run", "Rename", "Delete", "Put on key row", "Edit text", "Close brackets"])
      expect(drawing.queryByRole("button", { name })).toBeNull();
  });
});

describe("the line between the diagram and the bar", () => {
  afterEach(cleanup);

  function drawLine(status: () => FileStatus): FakeEditor {
    const fake = fakeEditor(PROGRAM);
    describeTheFileOf(fake, status);
    return drawWith(fake);
  }

  it("says where the file stands, with no button when nothing is missing", () => {
    drawLine(() => ({ words: "Loaded", tone: "good" }));
    const line = screen.getByTestId("file-status");
    expect(line.textContent?.trim()).toBe("Loaded");
    expect(line.dataset.tone).toBe("good");
    expect(within(line).queryByRole("button")).toBeNull();
    expect(line.previousElementSibling).toBe(screen.getByTestId("diagram"));
    expect(line.nextElementSibling).toBe(screen.getByTestId("action-bar"));
  });

  it("switches its button off from the tap until its run ends", async () => {
    const { promise: ended, resolve: end } = Promise.withResolvers<void>();
    const run = vi.fn(() => ended);
    const fake = drawLine(() => ({
      words: "Saved",
      tone: "plain",
      button: { label: "Load", run },
    }));
    const button = screen.getByTestId<HTMLButtonElement>("file-status-button");
    expect(button.textContent?.trim()).toBe("Load");
    await fireEvent.click(button);
    await fireEvent.click(button);
    expect(button.disabled).toBe(true);
    expect(run).toHaveBeenCalledTimes(1);
    expect(fake.echoClears).toBe(1);
    end();
    await waitFor(() => expect(button.disabled).toBe(false));
  });

  it("reports a run that fails, and can run again", async () => {
    const run = vi.fn(() => Promise.reject(new Error("no room")));
    const fake = drawLine(() => ({
      words: "Saved",
      tone: "plain",
      button: { label: "Load", run },
    }));
    const button = screen.getByTestId<HTMLButtonElement>("file-status-button");
    await fireEvent.click(button);
    await waitFor(() => expect(fake.reported).toEqual([new Error("no room")]));
    await waitFor(() => expect(button.disabled).toBe(false));
  });

  it("leads to what its words speak of", async () => {
    const reveal = vi.fn();
    drawLine(() => ({ words: "Stopped at line 3: no", tone: "bad", reveal }));
    await fireEvent.click(screen.getByRole("button", { name: "Stopped at line 3: no" }));
    expect(reveal).toHaveBeenCalledTimes(1);
  });

  it("offers an example in an empty diagram, which Undo takes back", async () => {
    const fake = fakeEditor("");
    describeTheFileOf(fake, () => ({ words: "No file", tone: "plain" }), {
      button: "Start from the example",
      text: PROGRAM,
    });
    drawWith(fake);
    const button = screen.getByTestId("start-from-example");
    expect(button.textContent?.trim()).toBe("Start from the example");
    await fireEvent.click(button);
    await waitFor(() => expect(heads()).toEqual(["save", "when", "message"]));
    expect(fake.text.text()).toBe(PROGRAM);
    expect(screen.queryByTestId("start-from-example")).toBeNull();
    fake.text.undo();
    await waitFor(() => expect(screen.getByTestId("start-from-example")).toBeTruthy());
    expect(fake.text.text()).toBe("");
  });
});

describe("what is selected", () => {
  const scrolled: [string | null | undefined, ScrollIntoViewOptions | boolean | undefined][] = [];

  beforeEach(() => {
    Element.prototype.scrollIntoView = function (
      this: HTMLElement,
      options?: ScrollIntoViewOptions | boolean,
    ) {
      scrolled.push([this.closest('[data-testid="step"]')?.getAttribute("data-step"), options]);
    };
  });

  afterEach(() => {
    cleanup();
    delete (Element.prototype as Partial<Element>).scrollIntoView;
    scrolled.length = 0;
  });

  it.each(DIAGRAM_STYLES)(
    "is scrolled into view once each time it changes, in the %s",
    async (style) => {
      const fake = setUp(PROGRAM, style);
      await fake.editor.lisp.call("select-next-step", []);
      await waitFor(() => expect(scrolled).toHaveLength(1));
      await fake.editor.lisp.call("select-next-step", []);
      await waitFor(() =>
        expect(scrolled).toEqual([
          ["save", { block: "nearest" }],
          ["when", { block: "nearest" }],
        ]),
      );
    },
  );
});
