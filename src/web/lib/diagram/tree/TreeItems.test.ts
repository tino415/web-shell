import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { afterEach, describe, expect, it } from "vitest";
import { defineDiagramCommands } from "../commands";
import DiagramView from "../DiagramView.svelte";
import { fakeEditor, type FakeEditor } from "../fake-editor.svelte";

const PROGRAM = `(defcommand greet ()
  "Say hello."
  (save-buffer)
  (when (buffer-modified-p)
    (say "hello")))
`;

function setUp(source = PROGRAM): FakeEditor {
  const fake = fakeEditor(source);
  fake.editor.lisp.defineFunction({
    name: "say",
    doc: "Say a text.",
    parameters: [{ name: "text", kind: "string" }],
    run: (value) => value,
  });
  fake.editor.lisp.defineFunction({ name: "ding", doc: "", parameters: [], run: () => null });
  fake.styles.saved = "tree";
  defineDiagramCommands(fake.editor, fake.styles);
  render(DiagramView, { editor: fake.editor, buffer: fake.buffer });
  return fake;
}

function heads(): (string | null)[] {
  return screen.getAllByTestId("step").map((step) => step.getAttribute("data-step"));
}

function step(head: string): HTMLElement {
  const row = screen.getAllByTestId("step").find((each) => each.dataset.step === head);
  if (!row) throw new Error(`no step ${head}`);
  return row;
}

async function tapText(row: HTMLElement): Promise<void> {
  await fireEvent.click(row.querySelector("button.text") as HTMLElement);
}

describe("the tree", () => {
  afterEach(cleanup);

  it("shows the words on a command's button behind its name", () => {
    setUp('(defcommand disk-space ()\n  :label "Disk")\n');
    expect(screen.getByTestId("definition-heading").textContent?.replace(/\s+/g, " ").trim()).toBe(
      'defcommand disk-space "Disk"',
    );
  });

  it("draws the whole program as an outline", () => {
    setUp();
    expect(screen.getByTestId("diagram").dataset.style).toBe("tree");
    expect(screen.getByTestId("definition").dataset.definition).toBe("greet");
    expect(heads()).toEqual(["save-buffer", "when", "say"]);
    expect(
      screen.getAllByTestId("step").map((row) => [row.dataset.step, row.dataset.depth]),
    ).toEqual([
      ["save-buffer", "1"],
      ["when", "1"],
      ["say", "2"],
    ]);
    expect(
      screen.getAllByTestId("slot-row").map((row) => row.querySelector(".text")?.textContent),
    ).toEqual(["condition = (buffer-modified-p)", 'text = "hello"']);
  });

  it("folds a row with its triangle and unfolds it with a second tap", async () => {
    setUp();
    const fold = within(step("when")).getByTestId("fold");
    expect(fold.textContent).toBe("▾");
    await fireEvent.click(fold);
    expect(heads()).toEqual(["save-buffer", "when"]);
    expect(screen.queryAllByTestId("slot-row")).toEqual([]);
    expect(within(step("when")).getByTestId("fold").textContent).toBe("▸");
    await fireEvent.click(within(step("when")).getByTestId("fold"));
    expect(heads()).toEqual(["save-buffer", "when", "say"]);
  });

  it("edits a slot from its row as the chip does", async () => {
    const fake = setUp();
    fake.answers.push("bye");
    const rows = screen.getAllByTestId("slot-row");
    await tapText(rows[rows.length - 1] as HTMLElement);
    await waitFor(() =>
      expect(fake.text.text()).toBe(`(defcommand greet ()
  "Say hello."
  (save-buffer)
  (when (buffer-modified-p)
    (say "bye")))
`),
    );
    expect(fake.reported).toEqual([]);
  });

  it("moves the selected step down", async () => {
    const fake = setUp();
    await tapText(step("save-buffer"));
    await fireEvent.click(screen.getByTestId("step-down"));
    expect(fake.text.text()).toBe(`(defcommand greet ()
  "Say hello."
  (when (buffer-modified-p)
    (say "hello"))
  (save-buffer))
`);
    expect(heads()).toEqual(["when", "say", "save-buffer"]);
  });

  it("unselects a step on a second tap", async () => {
    setUp();
    await tapText(step("save-buffer"));
    expect(screen.getByTestId("step-edit")).toBeTruthy();
    await tapText(step("save-buffer"));
    expect(screen.queryByTestId("step-edit")).toBeNull();
  });

  it("adds a step below the selected one", async () => {
    const fake = setUp();
    fake.answers.push("ding");
    await tapText(step("save-buffer"));
    await fireEvent.click(screen.getByTestId("add"));
    await waitFor(() => expect(heads()).toEqual(["save-buffer", "ding", "when", "say"]));
    expect(fake.text.text()).toBe(`(defcommand greet ()
  "Say hello."
  (save-buffer)
  (ding)
  (when (buffer-modified-p)
    (say "hello")))
`);
  });

  it("adds a step at the end of a body", async () => {
    const fake = setUp();
    fake.answers.push("say");
    fake.values.push("hi there");
    const adds = screen.getAllByTestId("add-step");
    expect(adds.map((add) => add.closest("[data-depth]")?.getAttribute("data-depth"))).toEqual([
      "2",
      "1",
    ]);
    expect(adds.map((add) => add.textContent?.trim())).toEqual([
      "Add step to when",
      "Add step to greet",
    ]);
    await fireEvent.click(adds[1] as HTMLElement);
    await waitFor(() => expect(heads()).toEqual(["save-buffer", "when", "say", "say"]));
    expect(fake.text.text()).toBe(`(defcommand greet ()
  "Say hello."
  (save-buffer)
  (when (buffer-modified-p)
    (say "hello"))
  (say "hi there"))
`);
    expect(fake.reported).toEqual([]);
  });

  it("folds the selected step with the fold command", async () => {
    const fake = setUp();
    await tapText(step("when"));
    await fake.editor.lisp.call("diagram-toggle-fold", []);
    await waitFor(() => expect(heads()).toEqual(["save-buffer", "when"]));
    await fake.editor.lisp.call("diagram-toggle-fold", []);
    await waitFor(() => expect(heads()).toEqual(["save-buffer", "when", "say"]));
  });

  it("selects a command by its row, and takes a parameter out by its own", async () => {
    const fake = setUp("(defcommand bare (who)\n  (say who))\n");
    await tapText(screen.getByTestId("definition"));
    fake.answers.push("Greets.");
    await fireEvent.click(screen.getByTestId("edit-doc"));
    await waitFor(() => expect(screen.getByTestId("doc").textContent).toContain("Greets."));
    await fireEvent.click(screen.getByTestId("parameter"));
    await waitFor(() => expect(fake.text.text()).not.toContain("(who)"));
  });
});
