import { afterEach, describe, expect, it } from "vitest";
import { defaultSlideList, recallSlideList, rememberSlideList } from "./slide-list";

afterEach(() => localStorage.clear());

describe("the slide list", () => {
  it("is all until one is chosen", () => {
    expect(defaultSlideList).toBe("all");
    expect(recallSlideList()).toBe("all");
  });

  it("is all when the kept value is not a list", () => {
    localStorage.setItem("web-shell.slide-list", "everything");
    expect(recallSlideList()).toBe("all");
  });

  it("is kept under its own key", () => {
    rememberSlideList("fits");
    expect(localStorage.getItem("web-shell.slide-list")).toBe("fits");
    expect(recallSlideList()).toBe("fits");
  });
});
