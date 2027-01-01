import { afterEach, describe, expect, it } from "vitest";
import {
  defaultPanelBody,
  recallPanelBody,
  recallSheetBody,
  rememberPanelBody,
  rememberSheetBody,
} from "./panel-body";

afterEach(() => localStorage.clear());

describe("the body of the panel", () => {
  it("is the list until one is chosen", () => {
    expect(defaultPanelBody).toBe("list");
    expect(recallPanelBody()).toBe("list");
  });

  it("is the list when the kept value is not a body", () => {
    localStorage.setItem("web-shell.panel-body", "keyboard");
    expect(recallPanelBody()).toBe("list");
  });

  it("is kept under its own key", () => {
    rememberPanelBody("keys");
    expect(localStorage.getItem("web-shell.panel-body")).toBe("keys");
    expect(recallPanelBody()).toBe("keys");
  });
});

describe("the body of the sheet", () => {
  const touchScreen = (query: string) => ({ matches: query === "(pointer: coarse)" });
  const mouse = () => ({ matches: false });

  it("is the keys on a touch screen and the list elsewhere until one is chosen", () => {
    expect(recallSheetBody(touchScreen)).toBe("keys");
    expect(recallSheetBody(mouse)).toBe("list");
    expect(recallSheetBody(undefined)).toBe("list");
  });

  it("is kept apart from the body of the panel", () => {
    rememberPanelBody("keys");
    rememberSheetBody("list");
    expect(recallSheetBody(touchScreen)).toBe("list");
    expect(recallPanelBody()).toBe("keys");
  });
});
