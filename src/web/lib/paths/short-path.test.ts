import { describe, expect, it } from "vitest";
import { shortPath } from "./short-path";

describe("shortPath", () => {
  it("writes the home directory as a tilde", () => {
    expect(shortPath("/home/me/src", "/home/me", 40)).toBe("~/src");
    expect(shortPath("/home/me", "/home/me", 40)).toBe("~");
    expect(shortPath("/home/meow", "/home/me", 40)).toBe("/home/meow");
    expect(shortPath("/srv/data", undefined, 40)).toBe("/srv/data");
  });

  it("leaves a short path alone", () => {
    expect(shortPath("/", "/home/me", 20)).toBe("/");
    expect(shortPath("/home/me/src", "/home/me", 20)).toBe("~/src");
  });

  it("keeps the first and the last parts of a long path", () => {
    expect(shortPath("/home/me/src/web-shell/src/web/lib/blocks", "/home/me", 24)).toBe(
      "~/…/src/web/lib/blocks",
    );
    expect(shortPath("/usr/local/share/very/deep/folder", "/home/me", 22)).toBe(
      "/usr/…/deep/folder",
    );
  });

  it("cuts inside a single long name", () => {
    const shortened = shortPath("/" + "a".repeat(40), undefined, 11);
    expect(shortened).toHaveLength(11);
    expect(shortened).toContain("…");
  });
});
