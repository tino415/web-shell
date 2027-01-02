import "@testing-library/svelte/vitest";
import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import { FakeEditor } from "../screen/fake-editor.svelte";
import { ListContent, type ListField, type ListRow, type ListSpec } from "./list-content.svelte";
import ListView from "./ListView.svelte";

async function renderList(rows: ListRow[], more: Partial<ListSpec> = {}) {
  const editor = new FakeEditor();
  const content = new ListContent();
  await content.replace({ title: "Things", rows: () => rows, ...more });
  const buffer = editor.createBuffer({
    kind: "list",
    name: "*Things*",
    mode: "list-mode",
    content,
  });
  const { container, component } = render(ListView, { editor, buffer });
  return { editor, content, container, focus: () => component.focus() };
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

  const fields: ListField[] = [
    { name: "kind", label: "Kind" },
    { name: "state", label: "State", kind: "state", tones: { running: "ok" } },
  ];
  const fielded: ListRow[] = [
    { title: "b", fields: { kind: "Shell", state: "running" } },
    { title: "a", fields: { kind: "Text" } },
  ];

  it("draws no head, no chip and no box for a list without fields and actions", async () => {
    const { container } = await renderList([{ title: "a", detail: "b" }]);
    expect(screen.queryByRole("group", { name: "Columns" })).toBeNull();
    expect(container.querySelector(".state")).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("draws the fields of a row, a state as a chip, and no box without actions", async () => {
    const { container } = await renderList(fielded, { fields });
    expect(screen.getAllByRole("option").map((option) => wordsOf(option))).toEqual([
      "b Shell running",
      "a Text",
    ]);
    expect([...container.querySelectorAll(".state")].map((chip) => chip.className)).toEqual([
      expect.stringContaining("ok"),
    ]);
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("sorts by a tapped column head and turns on the next tap", async () => {
    const { content } = await renderList(fielded, { fields });
    const titles = () => content.visibleRows.map(({ title }) => title);
    await fireEvent.click(screen.getByText("Name"));
    expect(titles()).toEqual(["a", "b"]);
    expect(screen.getAllByRole("option").map((option) => wordsOf(option))).toEqual([
      "a Text",
      "b Shell running",
    ]);
    await fireEvent.click(screen.getByText("Name ↑"));
    expect(titles()).toEqual(["b", "a"]);
    expect(screen.getByText("Name ↓")).toBeTruthy();
  });

  it("marks by the box without running the row, and acts on what is marked", async () => {
    const run = vi.fn();
    const close = vi.fn();
    const { content } = await renderList([{ title: "a", run }, { title: "b" }, { title: "c" }], {
      actions: [{ label: "Close", run: close }],
    });
    expect(screen.queryByRole("toolbar")).toBeNull();
    await fireEvent.click(screen.getByLabelText("Mark a"));
    expect(run).not.toHaveBeenCalled();
    expect(wordsOf(screen.getByRole("toolbar"))).toBe("1 marked All Clear Close");
    await fireEvent.click(screen.getByText("All"));
    expect(screen.getByText("3 marked")).toBeTruthy();
    await fireEvent.click(screen.getByLabelText("Mark b"));
    await fireEvent.click(screen.getByText("Close"));
    expect(close).toHaveBeenCalledOnce();
    expect(close.mock.calls[0]![0].map(({ title }: ListRow) => title)).toEqual(["a", "c"]);
    await vi.waitFor(() => expect(content.markedRows).toHaveLength(2));
    await fireEvent.click(screen.getByText("Clear"));
    expect(screen.queryByRole("toolbar")).toBeNull();
  });

  it("greys an action that needs one row unless exactly one is marked", async () => {
    await renderList([{ title: "a" }, { title: "b" }], {
      actions: [{ label: "About", needsOneRow: true, run: () => undefined }],
    });
    const isGrey = () => screen.getByRole<HTMLButtonElement>("button", { name: "About" }).disabled;
    await fireEvent.click(screen.getByLabelText("Mark a"));
    expect(isGrey()).toBe(false);
    await fireEvent.click(screen.getByLabelText("Mark b"));
    expect(isGrey()).toBe(true);
  });

  it("keeps the filter on screen while it holds text, also when few rows are left", async () => {
    const many = Array.from({ length: 13 }, (_, index) => ({ title: `row ${index}` }));
    let rows: ListRow[] = many;
    const { content } = await renderList([], { rows: () => rows });
    await vi.waitFor(() => expect(screen.getByTestId("list-filter")).toBeTruthy());
    content.setFilter("row 1");
    rows = many.slice(0, 1);
    await content.refresh();
    await vi.waitFor(() => expect(screen.queryAllByRole("option")).toHaveLength(0));
    expect(screen.getByTestId("list-filter")).toBeTruthy();
    content.setFilter("");
    await vi.waitFor(() => expect(screen.queryByTestId("list-filter")).toBeNull());
  });

  it("says how many marked rows the filter hides, and the head box leaves those marked", async () => {
    const { content } = await renderList(fielded, {
      fields,
      actions: [{ label: "Close", run: () => undefined }],
    });
    await fireEvent.click(screen.getByLabelText("Mark b"));
    content.setFilter("text");
    await fireEvent.click(screen.getByLabelText("Mark every row"));
    expect(wordsOf(screen.getByRole("toolbar"))).toContain("2 marked, 1 hidden");
    await fireEvent.click(screen.getByLabelText("Mark every row"));
    expect(content.markedRows.map(({ title }) => title)).toEqual(["b"]);
  });

  it("marks and unmarks every row by the box of the head", async () => {
    const { content } = await renderList(fielded, {
      fields,
      actions: [{ label: "Close", run: () => undefined }],
    });
    await fireEvent.click(screen.getByLabelText("Mark every row"));
    expect(content.markedRows).toHaveLength(2);
    await fireEvent.click(screen.getByLabelText("Mark every row"));
    expect(content.markedRows).toHaveLength(0);
  });

  it("reports an action that fails", async () => {
    const { editor } = await renderList([{ title: "a" }], {
      actions: [{ label: "Close", run: () => Promise.reject(new Error("Not now")) }],
    });
    await fireEvent.click(screen.getByLabelText("Mark a"));
    await fireEvent.click(screen.getByText("Close"));
    await vi.waitFor(() => expect(editor.echo).toBe("Not now"));
  });

  it("shows the filter of a short list and puts the keys in it when asked", async () => {
    const { content, focus } = await renderList([{ title: "a" }]);
    expect(screen.queryByTestId("list-filter")).toBeNull();
    content.askForTheFilter();
    await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByTestId("list-filter")));
    focus();
    expect(document.activeElement).toBe(screen.getByTestId("list-filter"));
    screen.getByTestId("list-filter").blur();
    focus();
    expect(document.activeElement).toBe(screen.getByRole("listbox"));
  });
});

function wordsOf(element: HTMLElement): string {
  return element.textContent!.replace(/\s+/g, " ").trim();
}
