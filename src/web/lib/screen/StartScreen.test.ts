import "@testing-library/svelte/vitest";
import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, it } from "vitest";
import { nameAsWords } from "../lisp/shown-name";
import { FakeEditor } from "./fake-editor.svelte";
import StartScreen from "./StartScreen.svelte";

function buttonNames(): (string | undefined)[] {
  return screen.getAllByRole("button").map((button) => button.textContent?.trim());
}

describe("StartScreen", () => {
  it("offers the ways to start and runs the tapped one", async () => {
    const editor = new FakeEditor();
    render(StartScreen, { editor });
    expect(buttonNames()).toEqual([
      "Open file",
      "Open folder",
      "Start shell",
      "Open scratch",
      "Run command",
    ]);
    for (const button of screen.getAllByRole("button")) await fireEvent.click(button);
    expect(editor.commandNames).toEqual([
      "open-file",
      "open-folder",
      "start-shell",
      "open-scratch",
      "run-command",
    ]);
    expect(new Set(editor.commandsRun.map(({ startedBy }) => startedBy))).toEqual(
      new Set(["start"]),
    );
  });

  it("every row reads the name of its command as words", () => {
    const editor = new FakeEditor();
    editor.createBuffer({ kind: "text", name: "notes", mode: "text-mode", content: "" });
    render(StartScreen, { editor });
    const rows = screen.getAllByRole("button");
    expect(rows.map((row) => row.dataset.command)).toEqual([
      "open-file",
      "open-folder",
      "start-shell",
      "open-scratch",
      "run-command",
      "switch-to-buffer",
    ]);
    for (const row of rows) expect(row.textContent?.trim()).toBe(nameAsWords(row.dataset.command!));
  });

  it("offers the open buffers and lists them on a tap", async () => {
    const editor = new FakeEditor();
    for (const name of ["*shell* box", "notes"]) {
      editor.createBuffer({ kind: "text", name, mode: "text-mode", content: "" });
    }
    render(StartScreen, { editor });
    expect(buttonNames().at(-1)).toBe("Switch to buffer");
    await fireEvent.click(screen.getByRole("button", { name: "Switch to buffer" }));
    expect(editor.commandNames).toEqual(["switch-to-buffer"]);
  });

  it("is named web-shell and leaves the heading of level 1 to the header", () => {
    render(StartScreen, { editor: new FakeEditor() });
    expect(screen.getByText("web-shell")).toBeInstanceOf(HTMLElement);
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
  });
});
