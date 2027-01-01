import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { afterEach, describe, expect, it } from "vitest";
import { defineDiagramCommands } from "../commands";
import DiagramView from "../DiagramView.svelte";
import { fakeEditor, type FakeEditor } from "../fake-editor.svelte";

function setUp(source: string): FakeEditor {
  const fake = fakeEditor(source);
  fake.editor.lisp.defineFunction({
    name: "say",
    doc: "Say a text.",
    parameters: [{ name: "text", kind: "string" }],
    run: (value) => value,
  });
  fake.editor.lisp.defineFunction({ name: "c", doc: "", parameters: [], run: () => null });
  fake.styles.saved = "blocks";
  defineDiagramCommands(fake.editor, fake.styles);
  render(DiagramView, { editor: fake.editor, buffer: fake.buffer });
  return fake;
}

function heads(scope: HTMLElement = document.body): (string | null)[] {
  return within(scope)
    .queryAllByTestId("step")
    .map((step) => step.getAttribute("data-step"));
}

function block(head: string): HTMLElement {
  const found = screen.getAllByTestId("step").find((step) => step.dataset.step === head);
  if (!found) throw new Error(`no block ${head}`);
  return found;
}

async function select(head: string): Promise<void> {
  await fireEvent.click(within(block(head)).getAllByTestId("step-title")[0] as HTMLElement);
}

function sections(): HTMLElement[] {
  return screen.getAllByTestId("section");
}

describe("the blocks style", () => {
  afterEach(cleanup);

  it("draws a definition as a hat over its blocks in order", () => {
    setUp('(defcommand greet ()\n  "Say hello."\n  (save-buffer)\n  (message "hello"))\n');
    const hat = screen.getByTestId("definition");
    expect(hat.dataset.definition).toBe("greet");
    expect(within(hat).getByRole("heading", { name: "greet defcommand greet" })).toBeTruthy();
    expect(within(hat).getByText("defcommand greet")).toBeTruthy();
    expect(within(hat).getByText("Say hello.")).toBeTruthy();
    expect(heads(hat)).toEqual(["save-buffer", "message"]);
  });

  it("draws calls inside slots in place three levels deep, and folds the fourth", async () => {
    setUp("(defun f ()\n  (say (a (b (c (d 1))))))\n");
    const calls = screen.getAllByTestId("slot-call");
    expect(calls.map((call) => call.dataset.call)).toEqual(["a", "b", "c"]);
    expect(within(block("say")).getAllByTestId("slot-call")).toHaveLength(3);
    expect(heads()).toEqual(["say"]);
    const chip = within(calls[2] as HTMLElement).getByTestId("slot");
    expect(chip.textContent?.trim()).toBe("(d 1)");
    await fireEvent.click(screen.getByTestId("slot-open"));
    await waitFor(() => expect(heads()).toEqual(["say", "d"]));
    expect(heads(block("say"))).toEqual(["d"]);
  });

  it("selects a call opened four levels deep and edits it through the toolbar", async () => {
    const fake = setUp("(defun f ()\n  (say (a (b (c (d 1))))))\n");
    await fireEvent.click(screen.getByTestId("slot-open"));
    await waitFor(() => expect(heads()).toEqual(["say", "d"]));
    await select("d");
    fake.answers.push("(d 2)");
    await fireEvent.click(screen.getByTestId("step-edit"));
    await waitFor(() => expect(fake.text.text()).toBe("(defun f ()\n  (say (a (b (c (d 2))))))\n"));
    expect(fake.reported).toEqual([]);
    expect(heads()).toEqual(["say", "d"]);
    expect(screen.getByTestId("step-edit")).toBeTruthy();
  });

  it("edits a plain slot into the text as the cards do", async () => {
    const fake = setUp('(defun f ()\n  (say "hi")\n  (b))\n');
    fake.answers.push("bye");
    const hole = within(block("say")).getByTestId("slot");
    expect(hole.textContent?.trim()).toBe('text "hi"');
    await fireEvent.click(hole);
    await waitFor(() => expect(fake.text.text()).toBe('(defun f ()\n  (say "bye")\n  (b))\n'));
    expect(fake.reported).toEqual([]);
  });

  it("edits a call drawn in place as one slot", async () => {
    const fake = setUp("(defun f ()\n  (foo (bar a)))\n");
    fake.answers.push("(baz a)");
    await fireEvent.click(within(screen.getByTestId("slot-call")).getByTestId("call-title"));
    await waitFor(() => expect(fake.text.text()).toBe("(defun f ()\n  (foo (baz a)))\n"));
    expect(fake.reported).toEqual([]);
  });

  it("selects a block, moves it down, and unselects it on a second tap", async () => {
    const fake = setUp("(defun f ()\n  (a)\n  (b))\n");
    await select("a");
    expect(screen.getByTestId("step-edit")).toBeTruthy();
    await fireEvent.click(screen.getByTestId("step-down"));
    await waitFor(() => expect(fake.text.text()).toBe("(defun f ()\n  (b)\n  (a))\n"));
    await waitFor(() => expect(heads()).toEqual(["b", "a"]));
    await select("a");
    expect(screen.queryByTestId("step-edit")).toBeNull();
  });

  it("adds a step below the selected block", async () => {
    const fake = setUp("(defun f ()\n  (a)\n  (b))\n");
    fake.answers.push("c");
    await select("a");
    await fireEvent.click(screen.getByTestId("step-add-below"));
    await waitFor(() => expect(fake.text.text()).toBe("(defun f ()\n  (a)\n  (c)\n  (b))\n"));
    expect(fake.reported).toEqual([]);
  });

  it("adds a step at the end of a stack from its one button", async () => {
    const fake = setUp("(defun f ()\n  (a)\n  (b))\n");
    fake.answers.push("c");
    const adds = screen.getAllByTestId("add-step");
    expect(adds).toHaveLength(1);
    await fireEvent.click(adds[0] as HTMLElement);
    await waitFor(() => expect(fake.text.text()).toBe("(defun f ()\n  (a)\n  (b)\n  (c))\n"));
    await waitFor(() => expect(heads()).toEqual(["a", "b", "c"]));
  });

  it("shows only the button in an empty stack", () => {
    setUp("(defun f ())\n");
    expect(heads()).toEqual([]);
    expect(screen.getAllByTestId("add-step")).toHaveLength(1);
  });

  it("draws the arms of a branch as sections with their own stacks", () => {
    setUp("(defun f ()\n  (if (x)\n      (a)\n    (b)\n    (c)))\n");
    const [then, otherwise] = sections() as [HTMLElement, HTMLElement];
    expect(sections().map((section) => section.dataset.section)).toEqual(["if", "otherwise"]);
    expect(within(block("if")).getAllByTestId("section")).toHaveLength(2);
    expect(
      within(then)
        .getAllByTestId("slot-call")
        .map((call) => call.dataset.call),
    ).toEqual(["x"]);
    expect(heads(then)).toEqual(["a"]);
    expect(heads(otherwise)).toEqual(["b", "c"]);
    expect(within(then).queryByTestId("add-step")).toBeNull();
    expect(within(otherwise).getAllByTestId("add-step")).toHaveLength(1);
  });

  it("shows the label of a when once, with its slot on the section's line", () => {
    setUp("(defun f ()\n  (when (ready)\n    (a)))\n");
    expect(within(block("when")).getAllByText("when")).toHaveLength(1);
    expect(
      within(sections()[0] as HTMLElement)
        .getAllByTestId("slot-call")
        .map((call) => call.dataset.call),
    ).toEqual(["ready"]);
  });

  it("draws a loose step as a single block", () => {
    setUp('(message "loose")\n(defun f ()\n  (a))\n');
    expect(heads()).toEqual(["message", "a"]);
    expect(within(screen.getByTestId("definition")).queryAllByTestId("step")).toHaveLength(1);
  });

  it("shows the text of a text step in the mono font", () => {
    setUp("(defun f ()\n  42)\n");
    expect(within(screen.getByTestId("step")).getByText("42").tagName).toBe("CODE");
  });
});
