import { describe, expect, it } from "vitest";
import { pageTitle } from "./page-title";

describe("pageTitle", () => {
  it("names the session's folder from the home, as the header does", () => {
    expect(pageTitle("/home/demo/notes-app", "/home/demo")).toBe("~/notes-app · web-shell");
  });

  it("keeps a folder outside the home whole", () => {
    expect(pageTitle("/etc", "/home/demo")).toBe("/etc · web-shell");
  });

  it("shortens a deep folder in the middle", () => {
    const deep = "/home/demo/" + "projects/".repeat(8) + "notes-app";
    const title = pageTitle(deep, "/home/demo");
    expect(title.length).toBeLessThanOrEqual(40 + " · web-shell".length);
    expect(title).toMatch(/^~\/.*notes-app · web-shell$/);
  });

  it("is the app's name before a session has a folder", () => {
    expect(pageTitle(undefined, undefined)).toBe("web-shell");
  });
});
