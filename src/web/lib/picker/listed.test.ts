import { describe, expect, it } from "vitest";
import { listed } from "./listed";

interface Entry {
  label: string;
  usual?: true;
}

const entries = (count: number, more: { usual?: true } = {}): Entry[] =>
  Array.from({ length: count }, (_, index) => ({
    label: `${more.usual ? "usual" : "other"}-${String(index).padStart(3, "0")}`,
    ...more,
  }));

describe("what the list holds", () => {
  it("is everything when everything fits", () => {
    const { items, leftOut } = listed(entries(100), 103);
    expect(items).toHaveLength(100);
    expect(leftOut).toBe(0);
  });

  it("is the usual ones when not everything fits", () => {
    const usual = entries(40, { usual: true });
    const { items, leftOut } = listed([...usual, ...entries(460)], 103);
    expect(items).toEqual(usual);
    expect(leftOut).toBe(460);
  });

  it("is the first that fit when none is usual", () => {
    const { items, leftOut } = listed(entries(500), 103);
    expect(items).toEqual(entries(103));
    expect(leftOut).toBe(397);
  });

  it("is the first that fit of too many usual ones", () => {
    const { items, leftOut } = listed(entries(200, { usual: true }), 103);
    expect(items).toEqual(entries(103, { usual: true }));
    expect(leftOut).toBe(97);
  });

  it("is in letter order", () => {
    const { items } = listed([{ label: "ls" }, { label: "cat" }, { label: "Git" }], 103);
    expect(items.map(({ label }) => label)).toEqual(["cat", "Git", "ls"]);
  });
});
