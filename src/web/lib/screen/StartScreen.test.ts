import "@testing-library/svelte/vitest";
import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, it } from "vitest";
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
      "Open a file",
      "Open a folder",
      "New shell",
      "Scratch",
      "Run a command",
    ]);
    for (const button of screen.getAllByRole("button")) await fireEvent.click(button);
    expect(editor.commandNames).toEqual([
      "find-file",
      "open-directory",
      "shell",
      "scratch-buffer",
      "execute-extended-command",
    ]);
    expect(new Set(editor.commandsRun.map(({ startedBy }) => startedBy))).toEqual(
      new Set(["start"]),
    );
  });

  it("counts the open buffers and lists them on a tap", async () => {
    const editor = new FakeEditor();
    for (const name of ["*shell* box", "notes"]) {
      editor.createBuffer({ kind: "text", name, mode: "text-mode", content: "" });
    }
    render(StartScreen, { editor });
    expect(buttonNames().at(-1)).toBe("Buffers 2");
    await fireEvent.click(screen.getByRole("button", { name: "Buffers 2" }));
    expect(editor.commandNames).toEqual(["switch-to-buffer"]);
  });

  it("is named web-shell and leaves the heading of level 1 to the header", () => {
    render(StartScreen, { editor: new FakeEditor() });
    expect(screen.getByText("web-shell")).toBeInstanceOf(HTMLElement);
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
  });
});
