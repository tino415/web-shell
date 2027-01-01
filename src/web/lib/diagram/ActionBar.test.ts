import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { afterEach, describe, expect, it } from "vitest";
import ActionBar from "./ActionBar.svelte";
import { defineDiagramCommands } from "./commands";
import { diagramController, type DiagramController } from "./diagram-controller.svelte";
import { fakeEditor, type FakeEditor } from "./fake-editor.svelte";
import { describeDiagramsOf } from "./file-status";

let fake: FakeEditor;
let controller: DiagramController;

const HINT = "Tap a command or a step to change it";

function draw(source: string, { isLoaded = false } = {}): void {
  fake = fakeEditor(source);
  if (isLoaded)
    describeDiagramsOf(fake.editor, "diagram-mode", {
      status: () => ({ words: "Saved", tone: "plain" }),
      example: () => undefined,
    });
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
  await waitFor(() => expect(screen.queryByText(HINT)).toBeNull());
}

function labels(): (string | undefined)[] {
  return screen.getAllByRole("button").map((button) => button.textContent?.trim());
}

function press(testId: string): Promise<boolean> {
  return fireEvent.click(screen.getByTestId(testId));
}

describe("the bar under the diagram", () => {
  afterEach(cleanup);

  it("adds, and says what a tap does, while nothing is selected", () => {
    draw("(defun f ()\n  (a))");
    expect(labels()).toEqual(["+ Add"]);
    expect(screen.getByText(HINT)).toBeTruthy();
  });

  it("changes the selected command", async () => {
    draw("(defcommand f ()\n  (a))");
    await select("definition");
    expect(labels()).toEqual(["+ Add", "Rename", "Description", "Ask for…", "Delete"]);
    fake.answers.push("Effs");
    await press("rename-definition");
    await waitFor(() => expect(fake.text.text()).toBe('(defcommand f ()\n  :label "Effs"\n  (a))'));
    await press("delete-definition");
    await waitFor(() => expect(fake.text.text()).toBe(""));
    expect(labels()).toEqual(["+ Add"]);
  });

  it.each(["defun", "defmacro"])("never puts a %s on the key row", async (head) => {
    draw(`(${head} f ()\n  (a))`, { isLoaded: true });
    await select("definition");
    expect(labels()).toEqual(["+ Add", "Rename", "Description", "Ask for…", "Delete"]);
  });

  it("changes the selected step", async () => {
    draw("(defun f ()\n  (a)\n  (b))");
    await select("step");
    expect(labels()).toEqual(["+ Add", "Edit text", "↑", "↓", "Only when…", "Delete"]);
    expect(screen.getByTestId<HTMLButtonElement>("step-up").disabled).toBe(true);
    await press("step-down");
    await waitFor(() => expect(fake.text.text()).toBe("(defun f ()\n  (b)\n  (a))"));
    await waitFor(() =>
      expect(screen.getByTestId<HTMLButtonElement>("step-up").disabled).toBe(false),
    );
    expect(screen.getByTestId<HTMLButtonElement>("step-down").disabled).toBe(true);
    fake.answers.push("beep");
    await press("add");
    await waitFor(() => expect(fake.text.text()).toBe("(defun f ()\n  (b)\n  (a)\n  (beep))"));
    await press("step-delete");
    await waitFor(() => expect(fake.text.text()).toBe("(defun f ()\n  (b)\n  (a))"));
    expect(fake.reported).toEqual([]);
  });

  it("has no Edit text for a step of several lines", async () => {
    draw("(when t\n  (a))");
    await select("step");
    expect(labels()).toEqual(["+ Add", "↑", "↓", "Only when…", "Delete"]);
  });

  it("still adds a new command from a step where no more steps fit", async () => {
    draw("(defun f (x)\n  (if x (a) (b)))");
    controller.select(controller.steps.find(({ head }) => head === "a"));
    fake.answers.push("defcommand", "Wave");
    await press("add");
    await waitFor(() => expect(fake.text.text()).toContain("(defcommand wave ()"));
  });

  it("puts a command of a loaded file on the key row, and takes it off", async () => {
    const source = "(defcommand f ()\n  (a))\n";
    draw(source, { isLoaded: true });
    await select("definition");
    const bar = (keyRow: string) => [
      "+ Add",
      keyRow,
      "Rename",
      "Description",
      "Ask for…",
      "Delete",
    ];
    expect(labels()).toEqual(bar("Put on key row"));
    await press("toggle-key-row");
    await waitFor(() => expect(labels()).toEqual(bar("Take off key row")));
    expect(fake.text.text()).toBe(`${source}\n(add-to-list 'touch-row 'f)\n`);
    await press("toggle-key-row");
    await waitFor(() => expect(labels()).toEqual(bar("Put on key row")));
    expect(fake.text.text()).toBe(source);
  });

  it("repairs a broken part of one line", async () => {
    draw("(a");
    await select("unreadable");
    expect(labels()).toEqual(["Close brackets", "Edit text", "Show in text", "Delete"]);
    await press("close-brackets");
    await waitFor(() => expect(fake.text.text()).toBe("(a)"));
  });

  it("has no Edit text for a broken part of three lines", async () => {
    draw("(defun f ()\n  (when t\n    (a))\n");
    await select("unreadable");
    expect(labels()).toEqual(["Close brackets", "Show in text", "Delete"]);
  });

  it("closes no string that was left open", async () => {
    draw('(message "hi)');
    await select("unreadable");
    expect(labels()).toEqual(["Edit text", "Show in text", "Delete"]);
  });

  it("clears the last message when one of its buttons is pressed", async () => {
    draw("");
    fake.answers.push("defcommand", "wave");
    await press("add");
    expect(fake.echoClears).toBe(1);
  });
});
