import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { defineDiagramCommands } from "./commands";
import DiagramView from "./DiagramView.svelte";
import { fakeEditor, type FakeEditor } from "./fake-editor.svelte";
import { DIAGRAM_STYLES, type DiagramStyle } from "./style";

const PROGRAM = `(defcommand greet ()
  "Say hello."
  (save-buffer)
  (when (buffer-modified-p)
    (message "hello")))
`;

function setUp(source = PROGRAM, style?: DiagramStyle): FakeEditor {
  const fake = fakeEditor(source);
  fake.styles.saved = style;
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
    expect(screen.getByRole("heading", { name: "greet defcommand greet" })).toBeTruthy();
    expect(heads()).toEqual(["save-buffer", "when", "message"]);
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

  it("has one Add step at the end of each list of steps", () => {
    setUp();
    expect(screen.getAllByTestId("add-step")).toHaveLength(2);
  });

  it("inserts the chosen call into the text", async () => {
    const fake = setUp();
    fake.answers.push("say");
    fake.values.push("hi there");
    await fireEvent.click(screen.getAllByTestId("add-step").at(-1)!);
    await waitFor(() => expect(heads()).toEqual(["save-buffer", "when", "message", "say"]));
    expect(fake.text.text()).toBe(`(defcommand greet ()
  "Say hello."
  (save-buffer)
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
    expect(fake.text.text()).not.toContain("save-buffer");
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
    await fake.editor.lisp.call("diagram-cycle-style", []);
    await waitFor(() => expect(screen.getByTestId("diagram").dataset.style).toBe("blocks"));
    const blocks = screen.getByTestId("blocks-items");
    expect(screen.getAllByTestId("definition").map((each) => blocks.contains(each))).toEqual([
      true,
    ]);
    await fake.editor.lisp.call("diagram-cycle-style", []);
    await waitFor(() => expect(screen.getByTestId("tree-items")).toBeTruthy());
    expect(screen.queryByTestId("blocks-items")).toBeNull();
    await fake.editor.lisp.call("diagram-cycle-style", []);
    await waitFor(() => expect(heads()).toEqual(["save-buffer", "when", "message"]));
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
    expect(screen.getByTestId("new-command").closest("[data-buttons-take-enter]")).toBeTruthy();
  });

  it("says how to start an empty file, and starts it", async () => {
    const fake = setUp("");
    expect(screen.getByText("Nothing here yet. Start with New command.")).toBeTruthy();
    fake.answers.push("greet");
    await fireEvent.click(screen.getByTestId("new-command"));
    await waitFor(() => expect(screen.getByTestId("definition")).toBeTruthy());
    expect(fake.text.text()).toBe('(defcommand greet ()\n  "Describe what this command does.")\n');
    expect(screen.queryByText("Nothing here yet. Start with New command.")).toBeNull();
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
      expect(screen.getByTestId("new-command")).toBeTruthy();
    }
  });

  it("clears the last message when a step is selected", async () => {
    const fake = setUp(undefined, style);
    await fireEvent.click(titleOf(screen.getAllByTestId("step")[0]!));
    expect(fake.echoClears).toBe(1);
  });

  it("has every action in the bar and none in the drawing", async () => {
    setUp(`${PROGRAM}\n(oops`, style);
    await fireEvent.click(screen.getByTestId("definition-heading"));
    const drawing = within(screen.getByTestId("diagram"));
    for (const name of ["Run", "Rename", "Delete", "Label", "Edit", "Close brackets"])
      expect(drawing.queryByRole("button", { name })).toBeNull();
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
      await fake.editor.lisp.call("diagram-next-step", []);
      await waitFor(() => expect(scrolled).toHaveLength(1));
      await fake.editor.lisp.call("diagram-next-step", []);
      await waitFor(() =>
        expect(scrolled).toEqual([
          ["save-buffer", { block: "nearest" }],
          ["when", { block: "nearest" }],
        ]),
      );
    },
  );
});
