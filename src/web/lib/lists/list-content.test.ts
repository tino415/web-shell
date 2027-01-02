import { describe, expect, it, vi } from "vitest";
import { ListContent, type ListAction, type ListRow } from "./list-content.svelte";

function rows(...titles: string[]): ListRow[] {
  return titles.map((title) => ({ title }));
}

describe("ListContent", () => {
  it("narrows the rows to those matching the filter and puts the cursor on the first", async () => {
    const list = new ListContent();
    await list.replace({
      title: "T",
      rows: () => [...rows("alpha", "beta"), { title: "x", detail: "Alphabet" }],
    });
    list.moveCursor(2);
    list.setFilter("alp");
    expect(list.visibleRows.map((row) => row.title)).toEqual(["alpha", "x"]);
    expect(list.cursor).toBe(0);
  });

  it("keeps the cursor inside the rows", async () => {
    const list = new ListContent();
    await list.replace({ title: "T", rows: () => rows("a", "b") });
    list.moveCursor(-1);
    expect(list.cursor).toBe(0);
    list.moveCursor(5);
    expect(list.rowAtCursor?.title).toBe("b");
  });

  it("runs the source again on refresh", async () => {
    let titles = ["a", "b", "c"];
    const list = new ListContent();
    await list.replace({ title: "T", rows: () => rows(...titles) });
    list.moveCursor(2);
    titles = ["a"];
    await list.refresh();
    expect(list.rows.map((row) => row.title)).toEqual(["a"]);
    expect(list.cursor).toBe(0);
  });

  it("drops a slow refresh that ends after a newer one", async () => {
    const answers: ((rows: ListRow[]) => void)[] = [];
    const list = new ListContent();
    const source = vi.fn<() => Promise<ListRow[]>>(
      () => new Promise((resolve) => answers.push(resolve)),
    );
    source.mockResolvedValueOnce(rows("a", "b"));
    await list.replace({ title: "T", rows: source });
    const slow = list.refresh();
    const newer = list.refresh();
    answers[1]!(rows("b"));
    answers[0]!(rows("a", "b"));
    await Promise.all([slow, newer]);
    expect(list.rows.map(({ title }) => title)).toEqual(["b"]);
  });

  it("says why an action failed when the refresh after it fails too", async () => {
    const list = new ListContent();
    const source = vi.fn<() => ListRow[]>(() => {
      throw new Error("no rows");
    });
    source.mockReturnValueOnce(rows("a"));
    await list.replace({ title: "T", rows: source });
    const run = () => Promise.reject(new Error("half done"));
    await expect(list.runOnMarked({ label: "Drop", run })).rejects.toThrow("half done");
  });

  it("can start with the cursor on the last row", async () => {
    const list = new ListContent();
    await list.replace({ title: "T", rows: () => rows("a", "b", "c"), cursorAtEnd: true });
    expect(list.cursor).toBe(2);
  });

  const files = (...sizes: [string, number | undefined, string][]): ListRow[] =>
    sizes.map(([title, size, kind]) => ({ title, fields: { size, kind } }));

  async function listOfFiles(rowsOfFiles: ListRow[], actions: readonly ListAction[] = []) {
    const list = new ListContent();
    await list.replace({
      title: "Files",
      rows: () => rowsOfFiles,
      fields: [
        { name: "size", label: "Size", kind: "number" },
        { name: "kind", label: "Kind" },
      ],
      actions,
    });
    return { list, titles: () => list.visibleRows.map(({ title }) => title) };
  }

  const orderOf = (list: ListContent, label: string) =>
    list.orders.find((order) => order.label === label)!;

  it("sorts numbers by value and turns the same order round, rows without a value last", async () => {
    const { list, titles } = await listOfFiles(
      files(["c", 100, "x"], ["a", 9, "x"], ["none", undefined, "x"], ["b", 20, "x"]),
    );
    list.sortBy(orderOf(list, "Size"));
    expect(titles()).toEqual(["a", "b", "c", "none"]);
    list.sortBy(orderOf(list, "Size"));
    expect(titles()).toEqual(["c", "b", "a", "none"]);
  });

  it("sorts text with its numbers in order, and turns the given order round", async () => {
    const { list, titles } = await listOfFiles(files(["f10", 1, "x"], ["f9", 1, "x"]));
    expect(list.orders.map(({ label }) => label)).toEqual(["As listed", "Name", "Size", "Kind"]);
    list.sortBy(orderOf(list, "As listed"));
    expect(titles()).toEqual(["f9", "f10"]);
    list.sortBy(orderOf(list, "As listed"));
    expect(titles()).toEqual(["f10", "f9"]);
    list.sortBy(orderOf(list, "Name"));
    expect(titles()).toEqual(["f9", "f10"]);
  });

  it("finds a row by the value of a field", async () => {
    const { list, titles } = await listOfFiles(files(["a", 1, "Folder"], ["b", 27, "Text"]));
    list.setFilter("fold");
    expect(titles()).toEqual(["a"]);
    list.setFilter("27");
    expect(titles()).toEqual(["b"]);
  });

  describe("marks", () => {
    const noAction: ListAction = { label: "Nothing", run: () => undefined };

    async function changingList(...first: ListRow[]) {
      let now = first;
      const list = new ListContent();
      await list.replace({ title: "T", rows: () => now, actions: [noAction] });
      return { list, change: (...next: ListRow[]) => (now = next) };
    }

    it("go with their rows when a refresh drops them", async () => {
      const { list, change } = await changingList({ title: "a" }, { title: "b" });
      list.markEveryVisibleRow();
      change({ title: "b" });
      await list.refresh();
      expect(list.markedRows.map(({ title }) => title)).toEqual(["b"]);
      change({ title: "a" }, { title: "b" });
      await list.refresh();
      expect(list.markedRows.map(({ title }) => title)).toEqual(["b"]);
    });

    it("stay on a row whose title changes and whose id does not", async () => {
      const { list, change } = await changingList({ id: "1", title: "box 2" });
      list.mark(list.rows[0]!);
      change({ id: "1", title: "box" }, { id: "2", title: "box 2" });
      await list.refresh();
      expect(list.markedRows.map(({ title }) => title)).toEqual(["box"]);
    });

    it("are not taken by a list without actions", async () => {
      const list = new ListContent();
      await list.replace({ title: "T", rows: () => rows("a") });
      list.markEveryVisibleRow();
      expect(list.markedRows).toEqual([]);
    });

    it("of every row are those the filter shows", async () => {
      const { list } = await changingList({ title: "alpha" }, { title: "beta" });
      list.setFilter("alp");
      list.markEveryVisibleRow();
      list.setFilter("");
      expect(list.markedRows.map(({ title }) => title)).toEqual(["alpha"]);
    });

    it("are handed to an action, after which the rows are read again, also when it fails", async () => {
      const { list, change } = await changingList({ title: "a" }, { title: "b" });
      list.mark(list.rows[0]!);
      const run = vi.fn(() => {
        change({ title: "b" });
        throw new Error("half done");
      });
      await expect(list.runOnMarked({ label: "Drop", run })).rejects.toThrow("half done");
      expect(run).toHaveBeenCalledWith([{ title: "a" }]);
      expect(list.rows.map(({ title }) => title)).toEqual(["b"]);
      expect(list.markedRows).toEqual([]);
    });
  });
});
