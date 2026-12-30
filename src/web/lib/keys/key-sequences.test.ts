import { describe, expect, it } from "vitest";
import { applyModifiers, noModifiers, sequenceForKey, sequenceForPagerKey } from "./key-sequences";

const ctrl = { ctrl: true, alt: false };
const alt = { ctrl: false, alt: true };

describe("sequenceForKey", () => {
  it("sends the plain sequences", () => {
    expect(sequenceForKey("Escape", noModifiers, false)).toBe("\x1b");
    expect(sequenceForKey("Tab", noModifiers, false)).toBe("\t");
    expect(sequenceForKey("Enter", noModifiers, false)).toBe("\r");
    expect(sequenceForKey("ArrowUp", noModifiers, false)).toBe("\x1b[A");
    expect(sequenceForKey("ArrowLeft", noModifiers, false)).toBe("\x1b[D");
    expect(sequenceForKey("Home", noModifiers, false)).toBe("\x1b[H");
    expect(sequenceForKey("End", noModifiers, false)).toBe("\x1b[F");
    expect(sequenceForKey("PageUp", noModifiers, false)).toBe("\x1b[5~");
    expect(sequenceForKey("PageDown", noModifiers, false)).toBe("\x1b[6~");
  });

  it("sends the application cursor sequences when the program asked for them", () => {
    expect(sequenceForKey("ArrowDown", noModifiers, true)).toBe("\x1bOB");
    expect(sequenceForKey("Home", noModifiers, true)).toBe("\x1bOH");
  });

  it("encodes modifiers on cursor and page keys", () => {
    expect(sequenceForKey("ArrowRight", ctrl, false)).toBe("\x1b[1;5C");
    expect(sequenceForKey("ArrowRight", alt, true)).toBe("\x1b[1;3C");
    expect(sequenceForKey("PageUp", { ctrl: true, alt: true }, false)).toBe("\x1b[5;7~");
  });

  it("prefixes Escape for Alt on the other keys", () => {
    expect(sequenceForKey("Enter", alt, false)).toBe("\x1b\r");
  });
});

describe("applyModifiers", () => {
  it("leaves typed text alone without modifiers", () => {
    expect(applyModifiers("ls", noModifiers)).toBe("ls");
  });

  it("turns a letter into its control character", () => {
    expect(applyModifiers("c", ctrl)).toBe("\x03");
    expect(applyModifiers("D", ctrl)).toBe("\x04");
    expect(applyModifiers("[", ctrl)).toBe("\x1b");
    expect(applyModifiers(" ", ctrl)).toBe("\x00");
  });

  it("gives Ctrl to the first of several letters that arrive at once", () => {
    expect(applyModifiers("xf", ctrl)).toBe("\x18f");
  });

  it("prefixes Escape for Alt", () => {
    expect(applyModifiers("b", alt)).toBe("\x1bb");
    expect(applyModifiers("x", { ctrl: true, alt: true })).toBe("\x1b\x18");
  });
});

describe("sequenceForPagerKey", () => {
  it("sends q and Space as typed and the rest as the key bar does", () => {
    expect(sequenceForPagerKey("q", false)).toBe("q");
    expect(sequenceForPagerKey("Space", false)).toBe(" ");
    expect(sequenceForPagerKey("ArrowUp", false)).toBe("\x1b[A");
    expect(sequenceForPagerKey("ArrowDown", true)).toBe("\x1bOB");
    expect(sequenceForPagerKey("Enter", false)).toBe("\r");
  });
});
