import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { afterEach, describe, expect, it } from "vitest";
import ActionBar from "./ActionBar.svelte";
import { defineDiagramCommands } from "./commands";
import { diagramController, type DiagramController } from "./diagram-controller.svelte";
import { fakeEditor, type FakeEditor } from "./fake-editor.svelte";

let fake: FakeEditor;
let controller: DiagramController;

function draw(source: string): void {
  fake = fakeEditor(source);
  defineDiagramCommands(fake.editor, fake.styles);
  fake.editor.lisp.defineFunction({
    name: "beep",
    doc: "Beep.",
    parameters: [],
    run: () => null,
  });
  controller = diagramController(fake.editor, fake.buffer);
  render(ActionBar, { controller });
}

async function select(what: "definition" | "step" | "unreadable"): Promise<void> {
  const { definitions, items } = controller.projection.diagram;
  const broken = items.flatMap((item) => (item.type === "unreadable" ? [item.part] : []));
  controller.select(
    { definition: definitions[0], step: controller.steps[0], unreadable: broken[0] }[what],
  );
  await waitFor(() => expect(screen.queryByTestId("new-command")).toBeNull());
}

function labels(): (string | undefined)[] {
  return screen.getAllByRole("button").map((button) => button.textContent?.trim());
}

function press(testId: string): Promise<boolean> {
  return fireEvent.click(screen.getByTestId(testId));
}

describe("the bar under the diagram", () => {
  afterEach(cleanup);

  it("starts something new while nothing is selected", () => {
    draw("(defun f ()\n  (a))");
    expect(labels()).toEqual(["New command", "Add line"]);
  });

  it("changes the selected command", async () => {
    draw("(defcommand f ()\n  (a))");
    await select("definition");
    expect(labels()).toEqual(["Add step", "Rename", "Label", "Doc", "Parameter", "Delete"]);
    fake.answers.push("Effs");
    await press("edit-label");
    await waitFor(() => expect(fake.text.text()).toBe('(defcommand f ()\n  :label "Effs"\n  (a))'));
    await press("delete-definition");
    await waitFor(() => expect(fake.text.text()).toBe(""));
    expect(labels()).toEqual(["New command", "Add line"]);
  });

  it.each(["defun", "defmacro"])("has no Label for a %s", async (head) => {
    draw(`(${head} f ()\n  (a))`);
    await select("definition");
    expect(labels()).toEqual(["Add step", "Rename", "Doc", "Parameter", "Delete"]);
  });

  it("changes the selected step", async () => {
    draw("(defun f ()\n  (a)\n  (b))");
    await select("step");
    expect(labels()).toEqual(["Edit", "↑", "↓", "Delete", "Wrap in when", "Add below"]);
    expect(screen.getByTestId<HTMLButtonElement>("step-up").disabled).toBe(true);
    await press("step-down");
    await waitFor(() => expect(fake.text.text()).toBe("(defun f ()\n  (b)\n  (a))"));
    await waitFor(() =>
      expect(screen.getByTestId<HTMLButtonElement>("step-up").disabled).toBe(false),
    );
    expect(screen.getByTestId<HTMLButtonElement>("step-down").disabled).toBe(true);
    fake.answers.push("beep");
    await press("step-add-below");
    await waitFor(() => expect(fake.text.text()).toBe("(defun f ()\n  (b)\n  (a)\n  (beep))"));
    await press("step-delete");
    await waitFor(() => expect(fake.text.text()).toBe("(defun f ()\n  (b)\n  (a))"));
    expect(fake.reported).toEqual([]);
  });

  it("has no Edit for a step of several lines", async () => {
    draw("(when t\n  (a))");
    await select("step");
    expect(labels()).toEqual(["↑", "↓", "Delete", "Wrap in when", "Add below"]);
  });

  it("adds nothing below a step where no more steps fit", async () => {
    draw("(defun f (x)\n  (if x (a) (b)))");
    controller.select(controller.steps.find(({ head }) => head === "a"));
    await waitFor(() =>
      expect(screen.getByTestId<HTMLButtonElement>("step-add-below").disabled).toBe(true),
    );
  });

  it("repairs a broken part of one line", async () => {
    draw("(a");
    await select("unreadable");
    expect(labels()).toEqual(["Close brackets", "Edit", "Delete", "Show the text"]);
    await press("close-brackets");
    await waitFor(() => expect(fake.text.text()).toBe("(a)"));
  });

  it("has no Edit for a broken part of three lines", async () => {
    draw("(defun f ()\n  (when t\n    (a))\n");
    await select("unreadable");
    expect(labels()).toEqual(["Close brackets", "Delete", "Show the text"]);
  });

  it("closes no string that was left open", async () => {
    draw('(message "hi)');
    await select("unreadable");
    expect(labels()).toEqual(["Edit", "Delete", "Show the text"]);
  });

  it("clears the last message when one of its buttons is pressed", async () => {
    draw("");
    fake.answers.push("wave");
    await press("new-command");
    expect(fake.echoClears).toBe(1);
  });
});
