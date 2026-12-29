import "@testing-library/svelte/vitest";
import { fireEvent, render, screen } from "@testing-library/svelte";
import { pointerDownWasPrevented } from "./dom-events";
import { describe, expect, it } from "vitest";
import { FakeEditor } from "./fake-editor.svelte";
import PrefixSheet from "./PrefixSheet.svelte";

function renderSheet() {
  const editor = new FakeEditor();
  editor.keys.openPrefix(
    ["C-x"],
    [
      { key: "C-s", label: "Save", isPrefix: false },
      { key: "4", label: "Other", isPrefix: true },
    ],
  );
  render(PrefixSheet, { editor });
  return editor;
}

describe("PrefixSheet", () => {
  it("shows the keys typed so far and one button per continuation", () => {
    renderSheet();
    const sheet = screen.getByTestId("prefix-sheet");
    expect(sheet.querySelector("h2")?.textContent).toBe("C-x");
    const choices = [...sheet.querySelectorAll<HTMLElement>("[data-key]")];
    expect(choices.map((choice) => choice.dataset.key)).toEqual(["C-s", "4"]);
    expect(choices.map((choice) => choice.textContent?.replace(/\s+/g, " ").trim())).toEqual([
      "C-s Save",
      "4 Other…",
    ]);
  });

  it("presses the tapped key", async () => {
    const editor = renderSheet();
    await fireEvent.click(screen.getByRole("button", { name: /Save/ }));
    expect(editor.keys.buttonPresses).toEqual(["C-s"]);
  });

  it("cancels on Cancel and on a tap outside", async () => {
    const editor = renderSheet();
    await fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await fireEvent.click(screen.getByTestId("prefix-backdrop"));
    expect(editor.keys.cancels).toBe(2);
  });

  it("does not take the focus on a press", () => {
    renderSheet();
    for (const button of screen.getAllByRole("button")) {
      expect(pointerDownWasPrevented(button)).toBe(true);
    }
  });
});
