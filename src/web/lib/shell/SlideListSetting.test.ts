import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SlideList } from "../picker/slide-list";
import SlideListSetting from "./SlideListSetting.svelte";

afterEach(cleanup);

function renderWith(list: SlideList) {
  const onChange = vi.fn<(list: SlideList) => void>();
  const { rerender } = render(SlideListSetting, { list, onChange });
  return { onChange, rerender };
}

const everything = () => screen.getByRole("button", { name: "Everything" });
const whatFits = () => screen.getByRole("button", { name: "What fits" });

describe("the slide list setting", () => {
  it("presses Everything for the whole list and says how to slide", () => {
    renderWith("all");
    expect(everything().getAttribute("aria-pressed")).toBe("true");
    expect(whatFits().getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByRole("status").textContent).toBe(
      "Every name: up and down by letter, slide left for single names",
    );
  });

  it("passes a click on What fits on and says what is listed then", async () => {
    const { onChange, rerender } = renderWith("all");
    await fireEvent.click(whatFits());
    expect(onChange.mock.calls).toEqual([["fits"]]);
    await rerender({ list: "fits" });
    expect(whatFits().getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("status").textContent).toBe(
      "Only what fits the screen, the most used first",
    );
  });
});
