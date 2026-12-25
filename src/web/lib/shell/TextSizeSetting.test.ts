import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TextSize } from "../terminal/text-size";
import TextSizeSetting from "./TextSizeSetting.svelte";

afterEach(cleanup);

function renderAt(size: TextSize) {
  const onChange = vi.fn<(size: TextSize) => void>();
  const { rerender } = render(TextSizeSetting, { size, columns: 49, onChange });
  return { onChange, rerender };
}

const smaller = () => screen.getByRole("button", { name: "Smaller text" });
const larger = () => screen.getByRole("button", { name: "Larger text" });

describe("the text size setting", () => {
  it("says the size and the columns that fit", () => {
    renderAt(13);
    expect(screen.getByRole("status").textContent).toBe("Size 13, 49 columns");
  });

  it("steps one size down and one size up", async () => {
    const { onChange } = renderAt(14);
    await fireEvent.click(smaller());
    await fireEvent.click(larger());
    expect(onChange.mock.calls).toEqual([[13], [16]]);
  });

  it("stops at the smallest size", async () => {
    const { onChange } = renderAt(10);
    expect(smaller().getAttribute("aria-disabled")).toBe("true");
    expect(larger().getAttribute("aria-disabled")).toBe("false");
    await fireEvent.click(smaller());
    expect(onChange).not.toHaveBeenCalled();
  });

  it("stops at the largest size", async () => {
    const { onChange } = renderAt(20);
    expect(larger().getAttribute("aria-disabled")).toBe("true");
    expect(smaller().getAttribute("aria-disabled")).toBe("false");
    await fireEvent.click(larger());
    expect(onChange).not.toHaveBeenCalled();
  });

  it("keeps the focus on the button that reached the end", async () => {
    const { rerender } = renderAt(11);
    smaller().focus();
    await fireEvent.click(smaller());
    await rerender({ size: 10 });
    expect(smaller().hasAttribute("disabled")).toBe(false);
    expect(document.activeElement).toBe(smaller());
  });
});
