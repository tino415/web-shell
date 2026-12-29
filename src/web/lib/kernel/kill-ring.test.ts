import { describe, expect, it } from "vitest";
import { BoundedKillRing } from "./kill-ring";

describe("BoundedKillRing", () => {
  it("answers the newest entry and writes each push to the clipboard", () => {
    const clipboard: string[] = [];
    const ring = new BoundedKillRing((text) => clipboard.push(text));
    ring.push("one");
    ring.push("two");
    expect(ring.current()).toBe("two");
    expect(clipboard).toEqual(["one", "two"]);
  });

  it("rotates to the previous entry and wraps around", () => {
    const ring = new BoundedKillRing();
    ring.push("one");
    ring.push("two");
    ring.push("three");
    expect(ring.rotate()).toBe("two");
    expect(ring.rotate()).toBe("one");
    expect(ring.rotate()).toBe("three");
  });

  it("starts again from the newest after a push", () => {
    const ring = new BoundedKillRing();
    ring.push("one");
    ring.push("two");
    ring.rotate();
    ring.push("three");
    expect(ring.current()).toBe("three");
  });

  it("keeps at most 60 entries", () => {
    const ring = new BoundedKillRing();
    for (let index = 0; index < 61; index++) ring.push(`entry ${index}`);
    for (let step = 0; step < 59; step++) ring.rotate();
    expect(ring.current()).toBe("entry 1");
    expect(ring.rotate()).toBe("entry 60");
  });

  it("replaces the newest entry, keeps the older ones and writes it to the clipboard", () => {
    const clipboard: string[] = [];
    const ring = new BoundedKillRing((text) => clipboard.push(text));
    ring.push("older");
    ring.push("line one");
    ring.replaceHead("line one\nline two");
    expect(ring.current()).toBe("line one\nline two");
    expect(ring.rotate()).toBe("older");
    expect(ring.rotate()).toBe("line one\nline two");
    expect(clipboard).toEqual(["older", "line one", "line one\nline two"]);
  });

  it("starts again from the newest after the newest is replaced", () => {
    const ring = new BoundedKillRing();
    ring.push("one");
    ring.push("two");
    ring.rotate();
    ring.replaceHead("two and more");
    expect(ring.current()).toBe("two and more");
  });

  it("takes a replacement as its first entry when it is empty", () => {
    const ring = new BoundedKillRing();
    ring.replaceHead("first");
    expect(ring.current()).toBe("first");
    expect(ring.rotate()).toBe("first");
  });

  it("is empty at first", () => {
    const ring = new BoundedKillRing();
    expect(ring.current()).toBeUndefined();
    expect(ring.rotate()).toBeUndefined();
  });
});
