import "@testing-library/svelte/vitest";
import { fireEvent, render, screen } from "@testing-library/svelte";
import { flushSync } from "svelte";
import { describe, expect, it } from "vitest";
import EchoArea from "./EchoArea.svelte";
import { FakeEditor } from "./fake-editor.svelte";

describe("EchoArea", () => {
  it("shows the echo, and the keys typed so far while a prefix is open", () => {
    const editor = new FakeEditor();
    editor.message("Saved notes.txt");
    render(EchoArea, { editor });
    const echo = screen.getByTestId("echo-area");
    expect(echo.textContent?.trim()).toBe("Saved notes.txt");
    editor.keys.openPrefix(["C-x", "4"], []);
    flushSync();
    expect(echo.textContent?.trim()).toBe("C-x 4-");
  });

  it("runs view-messages on a tap", async () => {
    const editor = new FakeEditor();
    render(EchoArea, { editor });
    await fireEvent.click(screen.getByTestId("echo-area"));
    expect(editor.commandsRun).toMatchObject([{ name: "view-messages", startedBy: "button" }]);
  });
});
