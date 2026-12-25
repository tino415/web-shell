import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { PickedWord } from "../output/picked-word";
import PickedWordRow from "./PickedWordRow.svelte";

afterEach(cleanup);

const place: PickedWord = {
  text: "src/app.ts:12:5",
  start: 0,
  end: 15,
  parts: ["src/app.ts", "12", "5"],
};
const address: PickedWord = { text: "https://example.com/a", start: 0, end: 21, parts: [] };

function renderRow(word: PickedWord) {
  const onAdd = vi.fn<(text: string) => void>();
  const onCopy = vi.fn<(text: string) => void>();
  const onClose = vi.fn();
  const props = { word, onPress: () => {}, onAdd, onCopy, onClose };
  const { rerender } = render(PickedWordRow, { props });
  return { onAdd, onCopy, onClose, rerender };
}

const choice = (name: string) => screen.getByRole("button", { name });

describe("the picked word's row", () => {
  test("offers the whole word first, chosen, and then its parts", () => {
    renderRow(place);
    const row = screen.getByRole("group", { name: "Picked word" });
    const pressed = [...row.querySelectorAll("[aria-pressed]")].map((button) => [
      button.textContent?.trim(),
      button.getAttribute("aria-pressed"),
    ]);
    expect(pressed).toEqual([
      ["src/app.ts:12:5", "true"],
      ["src/app.ts", "false"],
      ["12", "false"],
      ["5", "false"],
    ]);
  });

  test("Add to line gives the whole word until a part is chosen", async () => {
    const { onAdd } = renderRow(place);
    await fireEvent.click(choice("Add to line"));
    await fireEvent.click(choice("src/app.ts"));
    await fireEvent.click(choice("Add to line"));
    expect(onAdd.mock.calls).toEqual([["src/app.ts:12:5"], ["src/app.ts"]]);
  });

  test("Copy gives the chosen part", async () => {
    const { onCopy } = renderRow(place);
    await fireEvent.click(choice("12"));
    await fireEvent.click(choice("Copy"));
    expect(onCopy.mock.calls).toEqual([["12"]]);
  });

  test("a new word is chosen whole, whatever was chosen before", async () => {
    const { onAdd, rerender } = renderRow(place);
    await fireEvent.click(choice("12"));
    await rerender({ word: { ...place } });
    await fireEvent.click(choice("Add to line"));
    expect(onAdd.mock.calls).toEqual([["src/app.ts:12:5"]]);
  });

  test("equal pieces are offered once", () => {
    renderRow({ text: "<none>:<none>", start: 0, end: 13, parts: ["none", "none"] });
    expect(screen.getAllByRole("button", { name: "none" })).toHaveLength(1);
  });

  test("Close closes", async () => {
    const { onClose } = renderRow(place);
    await fireEvent.click(choice("Close"));
    expect(onClose).toHaveBeenCalledOnce();
  });

  test("a web address gets Open, in a new tab", () => {
    renderRow(address);
    const open = screen.getByRole("link", { name: "Open" });
    expect(open.getAttribute("href")).toBe("https://example.com/a");
    expect(open.getAttribute("target")).toBe("_blank");
    expect(open.getAttribute("rel")).toBe("noopener noreferrer");
  });

  test("any other word gets no Open", () => {
    renderRow(place);
    expect(screen.queryByRole("link", { name: "Open" })).toBeNull();
  });
});
