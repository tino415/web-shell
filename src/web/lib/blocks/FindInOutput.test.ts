import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { tick } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FoundText } from "../output/find-in-output";
import { plainOutput } from "../output/rendered-output";
import FindInOutput from "./FindInOutput.svelte";

const threeHundredLines = Array.from({ length: 300 }, (_, at) => `line-${at + 1}`).join("\n");
const textToFind = () => screen.getByRole<HTMLInputElement>("searchbox", { name: "Text to find" });
const count = () => screen.getByRole("status").textContent;
const numbers = () =>
  screen.getAllByRole("listitem").map((row) => row.querySelector(".number")?.textContent);

beforeEach(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
});

afterEach(cleanup);

async function openFind(text: string, query = "") {
  const onPick = vi.fn<(found: FoundText) => void>();
  const onClose = vi.fn();
  render(FindInOutput, { props: { output: plainOutput(text, 80), query, onPick, onClose } });
  await tick();
  return { onPick, onClose };
}

async function type(query: string) {
  await fireEvent.input(textToFind(), { target: { value: query } });
}

describe("FindInOutput", () => {
  it("opens on the text field and says how many lines there are", async () => {
    await openFind(threeHundredLines);

    expect(screen.getByRole("dialog", { name: "Find in the output" })).toBeTruthy();
    expect(document.activeElement).toBe(textToFind());
    expect(count()).toBe("300 lines");
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
  });

  it("counts one line as one line", async () => {
    await openFind("only");

    expect(count()).toBe("1 line");
  });

  it("lists the lines that hold the text, with their numbers, and says how many", async () => {
    await openFind(threeHundredLines);

    await type("LINE-15");

    expect(count()).toBe("11 of 300 lines");
    expect(numbers()).toEqual(["15", ...Array.from({ length: 10 }, (_, at) => `${150 + at}`)]);
    expect(screen.getAllByText("line-15", { selector: ".hit" })).toHaveLength(11);
  });

  it("says that nothing holds the text", async () => {
    await openFind(threeHundredLines);

    await type("nowhere");

    expect(count()).toBe("0 of 300 lines");
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
  });

  it("draws the first 200 lines and says so when more hold the text", async () => {
    await openFind(threeHundredLines);

    await type("line");

    expect(count()).toBe("300 of 300 lines");
    expect(screen.getAllByRole("listitem")).toHaveLength(200);
    expect(screen.getByText("Only the first 200 are drawn. Type more to narrow it.")).toBeTruthy();
  });

  it("hands over the place of the text in the line that is tapped", async () => {
    const { onPick } = await openFind(threeHundredLines);
    await type("e-150");

    await fireEvent.click(screen.getByRole("button", { name: "line-150" }));

    expect(onPick).toHaveBeenCalledExactlyOnceWith({ line: 149, start: 3, end: 8 });
  });

  it("hands over the first line when the text is sent with Enter", async () => {
    const { onPick } = await openFind(threeHundredLines);
    await type("line-15");

    await fireEvent.submit(textToFind().form!);

    expect(onPick).toHaveBeenCalledExactlyOnceWith({ line: 14, start: 0, end: 7 });
  });

  it("hands over nothing when Enter is pressed and no line holds the text", async () => {
    const { onPick } = await openFind(threeHundredLines);
    await type("nowhere");

    await fireEvent.submit(textToFind().form!);

    expect(onPick).not.toHaveBeenCalled();
  });

  it("closes from its close button", async () => {
    const { onClose } = await openFind(threeHundredLines);

    await fireEvent.click(screen.getByRole("button", { name: "Close find" }));

    expect(onClose).toHaveBeenCalledOnce();
  });

  it("closes from a press beside the sheet", async () => {
    const { onClose } = await openFind(threeHundredLines);
    const besideTheSheet = screen.getByRole("dialog");

    await fireEvent.pointerDown(besideTheSheet);
    await fireEvent.click(besideTheSheet);

    expect(onClose).toHaveBeenCalledOnce();
  });

  it("stays open when a press in the text field is let go beside the sheet", async () => {
    const { onClose } = await openFind(threeHundredLines, "line-15");

    await fireEvent.pointerDown(textToFind());
    await fireEvent.click(screen.getByRole("dialog"));

    expect(onClose).not.toHaveBeenCalled();
  });

  it("closes on Escape in the text field and leaves the text in it", async () => {
    const { onClose } = await openFind(threeHundredLines, "line-15");

    const untouched = await fireEvent.keyDown(textToFind(), { key: "Escape" });

    expect(onClose).toHaveBeenCalledOnce();
    expect(untouched).toBe(false);
  });

  it("starts with the text it is given, selected", async () => {
    await openFind(threeHundredLines, "line-15");

    expect(textToFind().value).toBe("line-15");
    expect([textToFind().selectionStart, textToFind().selectionEnd]).toEqual([0, 7]);
    expect(count()).toBe("11 of 300 lines");
  });
});
