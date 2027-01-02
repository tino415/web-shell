import "@testing-library/svelte/vitest";
import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import { FakeEditor } from "../screen/fake-editor.svelte";
import { CardContent, type CardSpec } from "./card-content.svelte";
import CardView from "./CardView.svelte";

async function renderCard(spec: Partial<CardSpec>) {
  const editor = new FakeEditor();
  const content = new CardContent("*About*");
  await content.replaceUnlessOvertaken({ title: "todo.txt", facts: () => [], ...spec });
  const buffer = editor.createBuffer({ kind: "card", name: "*About*", mode: "card-mode", content });
  const { container, component } = render(CardView, { editor, buffer });
  return { editor, container, focus: () => component.focus() };
}

describe("CardView", () => {
  it("shows the name, the kind as a chip and each value beside its name", async () => {
    const { container } = await renderCard({
      kind: "Text buffer",
      facts: () => [
        { name: "File", value: "/w/todo.txt" },
        { name: "State", value: "not saved", tone: "warn" },
      ],
    });
    expect(screen.getByRole("heading").textContent).toBe("todo.txt");
    expect(screen.getByText("Text buffer").className).toContain("chip");
    expect(screen.getByText("not saved").className).toContain("warn");
    expect([...container.querySelectorAll("dt")].map(wordsOf)).toEqual(["File", "State"]);
    expect([...container.querySelectorAll("dd")].map(wordsOf)).toEqual([
      "/w/todo.txt",
      "not saved",
    ]);
    expect(screen.queryByRole("toolbar")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("makes a button only of a value that leads on, and reports one that fails", async () => {
    const { editor } = await renderCard({
      facts: () => [
        { name: "File", value: "None" },
        { name: "Mode", value: "Text", run: () => Promise.reject(new Error("No such mode")) },
      ],
    });
    expect(screen.getAllByRole("button")).toHaveLength(1);
    await fireEvent.click(screen.getByRole("button", { name: "Text" }));
    await vi.waitFor(() => expect(editor.echo).toBe("No such mode"));
  });

  it("runs a tapped action once while it runs, and keeps Enter for the button", async () => {
    let finish = () => {};
    const run = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    await renderCard({ actions: [{ label: "Save", run }] });
    const save = screen.getByRole("button", { name: "Save" });
    await fireEvent.click(save);
    await fireEvent.click(save);
    expect(run).toHaveBeenCalledOnce();
    finish();
    expect(save.closest("[data-buttons-take-enter]")).toBeTruthy();
  });

  it("takes the keys without putting them on a button", async () => {
    const { container, focus } = await renderCard({ actions: [{ label: "Save", run: () => {} }] });
    focus();
    expect(document.activeElement).toBe(container.querySelector(".about"));
  });
});

function wordsOf(element: Element): string {
  return element.textContent!.replace(/\s+/g, " ").trim();
}
