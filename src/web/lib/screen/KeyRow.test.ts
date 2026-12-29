import "@testing-library/svelte/vitest";
import { fireEvent, render, screen } from "@testing-library/svelte";
import { pointerDownWasPrevented } from "./dom-events";
import { describe, expect, it } from "vitest";
import { FakeEditor, touchButton } from "./fake-editor.svelte";
import KeyRow from "./KeyRow.svelte";

function renderKeyRow() {
  const editor = new FakeEditor();
  editor.touchRow = [
    touchButton("Save", "C-x C-s", { command: "save-buffer" }),
    touchButton("TAB", "TAB", { key: "TAB" }),
  ];
  render(KeyRow, { editor });
  return editor;
}

describe("KeyRow", () => {
  it("shows the sticky modifiers, then one button per touch row entry", () => {
    renderKeyRow();
    const buttons = screen.getAllByRole("button");
    expect(buttons.map((button) => button.textContent?.replace(/\s+/g, " ").trim())).toEqual([
      "Ctrl",
      "Alt",
      "Save C-x C-s",
      "TAB",
    ]);
    expect(buttons.map((button) => button.dataset.key ?? button.dataset.command)).toEqual([
      "Ctrl",
      "Alt",
      "save-buffer",
      "TAB",
    ]);
  });

  it("arms a sticky modifier and lights it", async () => {
    const editor = renderKeyRow();
    const ctrl = screen.getByRole("button", { name: "Ctrl" });
    expect(ctrl.getAttribute("aria-pressed")).toBe("false");
    await fireEvent.click(ctrl);
    expect(editor.keys.sticky.control).toBe(true);
    expect(ctrl.getAttribute("aria-pressed")).toBe("true");
  });

  it("presses the touch button on a tap", async () => {
    const editor = renderKeyRow();
    await fireEvent.click(screen.getByRole("button", { name: /Save/ }));
    expect(editor.touchButtonsPressed.map((button) => button.label)).toEqual(["Save"]);
  });

  it("does not take the focus on a press", () => {
    renderKeyRow();
    for (const button of screen.getAllByRole("button")) {
      expect(pointerDownWasPrevented(button)).toBe(true);
    }
  });
});
