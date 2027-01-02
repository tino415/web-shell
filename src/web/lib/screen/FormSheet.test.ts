import "@testing-library/svelte/vitest";
import { fireEvent, render, screen, within } from "@testing-library/svelte";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { FormField } from "../kernel/contract";
import { pointerDownWasPrevented } from "./dom-events";
import { FakeEditor } from "./fake-editor.svelte";
import FormSheet from "./FormSheet.svelte";

beforeAll(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

const text: FormField = { label: "Find", optional: false, input: "ListRow" };
const folder: FormField = { label: "In folder", optional: true, input: "" };
const files: FormField = {
  label: "Files",
  optional: false,
  input: "ts",
  buttons: [{ value: "all", label: "All" }, { value: "ts" }],
};

function renderForm(
  fields: FormField[] = [text, folder, files],
  options: Parameters<FakeEditor["minibuffer"]["openForm"]>[1] = {},
) {
  const editor = new FakeEditor();
  editor.minibuffer.openForm(fields, options);
  const props = () => ({
    editor,
    form: editor.minibuffer.form!,
    active: editor.minibuffer.active!,
  });
  const { rerender } = render(FormSheet, props());
  return { editor, redraw: () => rerender(props()) };
}

function button(name: string): HTMLElement {
  return screen.getByRole("button", { name });
}

describe("FormSheet", () => {
  it("shows the title, each field with its answer and the pressed button", () => {
    renderForm();
    expect(screen.getByRole("heading", { name: "Find text" })).toBeTruthy();
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Find" }).value).toBe("ListRow");
    const optional = screen.getByRole<HTMLInputElement>("textbox", { name: "In folder" });
    expect(optional.placeholder).toBe("optional");
    const row = within(screen.getByRole("toolbar", { name: "Files" }));
    expect(row.getAllByRole("button").map((each) => [each.textContent, each.ariaPressed])).toEqual([
      ["All", "false"],
      ["ts", "true"],
    ]);
  });

  it("gives the keyboard to the field in use", async () => {
    const { editor, redraw } = renderForm();
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Find" }));
    editor.minibuffer.useField(2);
    await redraw();
    expect(document.activeElement).toBe(screen.getByRole("toolbar", { name: "Files" }));
  });

  it("uses the field that is focused, and types into it", async () => {
    const { editor } = renderForm();
    const input = screen.getByRole("textbox", { name: "In folder" });
    input.focus();
    await fireEvent.input(input, { target: { value: "~/src" } });
    expect(editor.minibuffer.fieldsUsed).toContain(1);
    expect(editor.minibuffer.inputs).toEqual(["~/src"]);
  });

  it("presses a button and keeps the keyboard where it was", async () => {
    const { editor } = renderForm();
    expect(pointerDownWasPrevented(button("All"))).toBe(true);
    await fireEvent.click(button("All"));
    expect(editor.minibuffer.buttonsPressed).toEqual([{ index: 2, value: "all" }]);
  });

  it("moves along the buttons with the arrows that point along them", async () => {
    const { editor } = renderForm();
    const row = screen.getByRole("toolbar", { name: "Files" });
    await fireEvent.keyDown(row, { key: "ArrowRight" });
    await fireEvent.keyDown(row, { key: "ArrowLeft" });
    expect(editor.minibuffer.selectionMoves).toEqual([-1, 1]);
  });

  it("presses the button a letter starts, and leaves the one already pressed", async () => {
    const { editor } = renderForm();
    const row = screen.getByRole("toolbar", { name: "Files" });
    for (const key of ["A", "t", "x", "Alt"]) await fireEvent.keyDown(row, { key });
    expect(editor.minibuffer.buttonsPressed).toEqual([{ index: 2, value: "all" }]);
  });

  it("lets go of the pressed button of an optional field with Backspace", async () => {
    const { editor } = renderForm([files, { ...files, label: "Style", optional: true }]);
    for (const name of ["Files", "Style"])
      await fireEvent.keyDown(screen.getByRole("toolbar", { name: new RegExp(`^${name}`) }), {
        key: "Backspace",
      });
    expect(editor.minibuffer.buttonsPressed).toEqual([{ index: 1, value: "ts" }]);
  });

  it("says what is wrong under its field and greys Run", () => {
    renderForm([text, { ...folder, input: "zz", wrong: "No match" }], { canRun: false });
    const input = screen.getByRole("textbox", { name: /^In folder/ });
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(input.getAttribute("aria-describedby")!)?.textContent).toBe(
      "No match",
    );
    expect(button("Run").getAttribute("aria-disabled")).toBe("true");
  });

  it("shows one row in place of the folded fields, and a tap opens them", async () => {
    const { editor } = renderForm([text, files, folder, folder], { folded: true });
    expect(screen.queryByRole("textbox", { name: "In folder" })).toBeNull();
    await fireEvent.click(screen.getByText("2 more, optional"));
    expect(editor.minibuffer.unfolded).toBe(1);
  });

  it("shows the names of the field in use, runs and cancels", async () => {
    const { editor } = renderForm([text, folder], { candidates: [{ value: "docs/" }] });
    await fireEvent.click(button("Run"));
    await fireEvent.click(screen.getByRole("option", { name: "docs/" }));
    await fireEvent.click(button("Cancel"));
    expect(editor.minibuffer.ran).toBe(1);
    expect(editor.minibuffer.picked).toEqual([{ value: "docs/" }]);
    expect(editor.minibuffer.quitted).toBe(1);
  });
});
