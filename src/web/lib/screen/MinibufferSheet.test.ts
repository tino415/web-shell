import "@testing-library/svelte/vitest";
import { fireEvent, render, screen } from "@testing-library/svelte";
import { pointerDownWasPrevented } from "./dom-events";
import { describe, expect, it } from "vitest";
import type { ActiveMinibuffer } from "../kernel/contract";
import { FakeEditor } from "./fake-editor.svelte";
import MinibufferSheet from "./MinibufferSheet.svelte";

function renderSheet() {
  const editor = new FakeEditor();
  editor.minibuffer.open(
    "Find file: ",
    [{ value: "/home/a.txt", label: "a.txt", detail: "12 KB" }, { value: "/home/b.txt" }],
    1,
    "/home/",
  );
  render(MinibufferSheet, { editor, active: editor.minibuffer.active as ActiveMinibuffer });
  return editor;
}

describe("MinibufferSheet", () => {
  it("shows the prompt, the input and the candidates with the selected one marked", () => {
    renderSheet();
    const sheet = screen.getByTestId("minibuffer");
    expect(sheet.textContent).toContain("Find file: ");
    const input = screen.getByTestId<HTMLInputElement>("minibuffer-input");
    expect(input.value).toBe("/home/");
    expect(input.getAttribute("autocapitalize")).toBe("off");
    expect(input.getAttribute("autocorrect")).toBe("off");
    expect(input.getAttribute("spellcheck")).toBe("false");
    const options = screen.getAllByRole("option");
    expect(options.map((option) => option.textContent?.replace(/\s+/g, " ").trim())).toEqual([
      "a.txt 12 KB",
      "/home/b.txt",
    ]);
    expect(options.map((option) => option.getAttribute("aria-selected"))).toEqual([
      "false",
      "true",
    ]);
  });

  it("focuses its input when it opens", () => {
    renderSheet();
    expect(document.activeElement).toBe(screen.getByTestId("minibuffer-input"));
  });

  it("sends what is typed", async () => {
    const editor = renderSheet();
    await fireEvent.input(screen.getByTestId("minibuffer-input"), { target: { value: "/home/x" } });
    expect(editor.minibuffer.inputs).toEqual(["/home/x"]);
  });

  it("shows the end of a path the editor filled in, and stays put while you type", async () => {
    const editor = new FakeEditor();
    editor.minibuffer.open("Find file: ", [], 0, "/home/");
    const active = () => editor.minibuffer.active as ActiveMinibuffer;
    const { rerender } = render(MinibufferSheet, { editor, active: active() });
    const input = screen.getByTestId<HTMLInputElement>("minibuffer-input");
    Object.defineProperty(input, "scrollWidth", { value: 400 });
    editor.minibuffer.setInput("/home/projects-of-the-year/");
    await rerender({ active: active() });
    expect(input.scrollLeft).toBe(400);

    input.scrollLeft = 20;
    await fireEvent.input(input, { target: { value: "/home/project-of-the-year/" } });
    await rerender({ active: active() });
    expect(input.scrollLeft).toBe(20);
  });

  it("picks a tapped candidate", async () => {
    const editor = renderSheet();
    await fireEvent.click(screen.getAllByRole("option")[0]!);
    expect(editor.minibuffer.picked.map((candidate) => candidate.value)).toEqual(["/home/a.txt"]);
  });

  it("quits on Cancel and accepts on OK", async () => {
    const editor = renderSheet();
    await fireEvent.click(screen.getByRole("button", { name: "OK" }));
    await fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(editor.minibuffer.accepted).toBe(1);
    expect(editor.minibuffer.quitted).toBe(1);
  });

  it("keeps the focus in its input on a press", () => {
    renderSheet();
    expect(pointerDownWasPrevented(screen.getAllByRole("option")[0]!)).toBe(true);
    expect(pointerDownWasPrevented(screen.getByRole("button", { name: "OK" }))).toBe(true);
  });
});
