import { describe, expect, it } from "vitest";
import { ListContent, type ListRow } from "./list-content.svelte";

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

  it("can start with the cursor on the last row", async () => {
    const list = new ListContent();
    await list.replace({ title: "T", rows: () => rows("a", "b", "c"), cursorAtEnd: true });
    expect(list.cursor).toBe(2);
  });
});
