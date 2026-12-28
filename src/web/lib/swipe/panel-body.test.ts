import { afterEach, describe, expect, it } from "vitest";
import { defaultPanelBody, recallPanelBody, rememberPanelBody } from "./panel-body";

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
