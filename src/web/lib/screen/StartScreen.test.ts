import "@testing-library/svelte/vitest";
import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, it } from "vitest";
import { FakeEditor } from "./fake-editor.svelte";
import StartScreen from "./StartScreen.svelte";

describe("StartScreen", () => {
  it("offers the ways to start and runs the tapped one", async () => {
    const editor = new FakeEditor();
    render(StartScreen, { editor });
    const names = screen.getAllByRole("button").map((button) => button.textContent?.trim());
    expect(names).toEqual(["Open a file", "Open a folder", "Terminal", "Scratch", "Run a command"]);
    for (const button of screen.getAllByRole("button")) await fireEvent.click(button);
    expect(editor.commandNames).toEqual([
      "find-file",
      "open-directory",
      "terminal",
      "scratch-buffer",
      "execute-extended-command",
    ]);
  });
});
