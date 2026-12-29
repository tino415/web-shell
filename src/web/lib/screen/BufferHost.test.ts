import "@testing-library/svelte/vitest";
import { render, screen } from "@testing-library/svelte";
import { flushSync } from "svelte";
import { describe, expect, it } from "vitest";
import BufferHost from "./BufferHost.svelte";
import { FakeEditor } from "./fake-editor.svelte";
import FocusProbeView from "./FocusProbeView.svelte";

const views = { probe: FocusProbeView };

function probeBuffer(editor: FakeEditor, name: string) {
  const content = { focusCalls: 0 };
  const buffer = editor.createBuffer({ kind: "probe", name, mode: "probe-mode", content });
  return { buffer, content };
}

describe("BufferHost", () => {
  it("shows the start screen while no buffer is open", () => {
    render(BufferHost, { editor: new FakeEditor(), views, focusWhenShown: false });
    expect(screen.getByTestId("start-screen")).toBeTruthy();
  });

  it("draws the current buffer with the view it names", () => {
    const editor = new FakeEditor();
    editor.show(probeBuffer(editor, "one").buffer);
    render(BufferHost, { editor, views, focusWhenShown: false });
    expect(screen.getByTestId("probe-view").textContent).toBe("one");
  });

  it("says so when no view is registered for the buffer", () => {
    const editor = new FakeEditor();
    editor.show(editor.createBuffer({ kind: "odd", name: "odd", mode: "m", content: {} }));
    render(BufferHost, { editor, views, focusWhenShown: false });
    expect(screen.getByTestId("buffer-host").textContent).toContain("no view is named “odd”");
  });

  it("focuses a newly shown view only when allowed", () => {
    const editor = new FakeEditor();
    const first = probeBuffer(editor, "one");
    const second = probeBuffer(editor, "two");
    editor.show(first.buffer);
    const { rerender } = render(BufferHost, { editor, views, focusWhenShown: false });
    expect(first.content.focusCalls).toBe(0);
    void rerender({ focusWhenShown: true });
    editor.show(second.buffer);
    flushSync();
    expect(screen.getByTestId("probe-view").textContent).toBe("two");
    expect(second.content.focusCalls).toBe(1);
  });
});
