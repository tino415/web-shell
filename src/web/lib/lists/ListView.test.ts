import "@testing-library/svelte/vitest";
import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import { FakeEditor } from "../screen/fake-editor.svelte";
import { ListContent, type ListRow } from "./list-content.svelte";
import ListView from "./ListView.svelte";

async function renderList(rows: ListRow[]) {
  const editor = new FakeEditor();
  const content = new ListContent();
  await content.replace({ title: "Things", rows: () => rows });
  const buffer = editor.createBuffer({
    kind: "list",
    name: "*Things*",
    mode: "list-mode",
    content,
  });
  render(ListView, { editor, buffer });
  return { editor, content };
}

describe("ListView", () => {
  it("shows the title and each row's title, detail and keys", async () => {
    await renderList([
      { title: "Save", detail: "Write the file", keys: "C-x C-s" },
      { title: "Bare" },
    ]);
    expect(screen.getByRole("heading").textContent).toBe("Things");
    const options = screen.getAllByRole("option");
    expect(options.map((option) => option.textContent?.replace(/\s+/g, " ").trim())).toEqual([
      "Save Write the file C-x C-s",
      "Bare",
    ]);
    expect(options[0]?.getAttribute("aria-selected")).toBe("true");
  });

  it("runs a tapped row and moves the cursor to it", async () => {
    const run = vi.fn();
    const { content } = await renderList([{ title: "a" }, { title: "b", run }]);
    await fireEvent.click(screen.getAllByRole("option")[1]!);
    expect(run).toHaveBeenCalledOnce();
    expect(content.cursor).toBe(1);
  });

  it("reports a row that fails", async () => {
    const { editor } = await renderList([
      { title: "a", run: () => Promise.reject(new Error("No such file")) },
    ]);
    await fireEvent.click(screen.getAllByRole("option")[0]!);
    await vi.waitFor(() => expect(editor.echo).toBe("No such file"));
  });

  it("offers a filter only above twelve rows", async () => {
    await renderList(Array.from({ length: 12 }, (_, index) => ({ title: `row ${index}` })));
    expect(screen.queryByTestId("list-filter")).toBeNull();
  });

  it("narrows the rows as one types in the filter", async () => {
    await renderList(Array.from({ length: 13 }, (_, index) => ({ title: `row ${index}` })));
    await fireEvent.input(screen.getByTestId("list-filter"), { target: { value: "row 1" } });
    expect(screen.getAllByRole("option").map((option) => option.textContent?.trim())).toEqual([
      "row 1",
      "row 10",
      "row 11",
      "row 12",
    ]);
  });
});
