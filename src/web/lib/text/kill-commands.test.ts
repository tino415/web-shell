import { describe, expect, it } from "vitest";
import { FakeKillRing } from "./fake-editor";
import * as kills from "./kill-commands";
import * as motion from "./motion-commands";
import { showPoint, textWithPoint } from "./test-text";

describe("kill commands", () => {
  it("kills the rest of the line, then the newline, appending the kills", () => {
    const ring = new FakeKillRing();
    const text = textWithPoint("ab|cd\nef");
    kills.killLine(text, ring);
    expect(showPoint(text)).toBe("ab|\nef");
    kills.killLine(text, ring);
    expect(showPoint(text)).toBe("ab|ef");
    expect(ring.current()).toBe("cd\n");
  });

  it("kills through the newline when only blanks follow the point", () => {
    const ring = new FakeKillRing();
    const text = textWithPoint("a|  \nb");
    kills.killLine(text, ring);
    expect(showPoint(text)).toBe("a|b");
    expect(ring.current()).toBe("  \n");
  });

  it("starts a new kill after the point moves", () => {
    const ring = new FakeKillRing();
    const text = textWithPoint("|ab\ncd");
    kills.killLine(text, ring);
    motion.forwardChar(text);
    kills.killLine(text, ring);
    expect(ring.current()).toBe("cd");
  });

  it("refuses kill-line at the end of the buffer", () => {
    expect(() => kills.killLine(textWithPoint("ab|"), new FakeKillRing())).toThrow("End of buffer");
  });

  it("kills words forward and back, prepending backward kills", () => {
    const ring = new FakeKillRing();
    const text = textWithPoint("one two| three");
    kills.killWord(text, ring);
    expect(showPoint(text)).toBe("one two|");
    expect(ring.current()).toBe(" three");
    const back = textWithPoint("one two three|");
    kills.backwardKillWord(back, ring);
    kills.backwardKillWord(back, ring);
    expect(showPoint(back)).toBe("one |");
    expect(ring.current()).toBe("two three");
  });

  it("kills and copies the region, or says there is none", () => {
    const ring = new FakeKillRing();
    const text = textWithPoint("a|bcd");
    expect(() => kills.killRegion(text, ring)).toThrow(
      "The mark is not set now, so there is no region",
    );
    text.setMark();
    motion.forwardChar(text);
    motion.forwardChar(text);
    kills.killRingSave(text, ring);
    expect(ring.current()).toBe("bc");
    expect(text.markActive).toBe(false);
    kills.killRegion(text, ring);
    expect(showPoint(text)).toBe("a|d");
    expect(ring.current()).toBe("bc");
  });

  it("yanks the last kill and cycles older ones with yank-pop", () => {
    const ring = new FakeKillRing();
    ring.push("old");
    ring.push("new");
    const text = textWithPoint("<|>");
    kills.yank(text, ring);
    expect(showPoint(text)).toBe("<new|>");
    expect(text.mark).toBe(1);
    kills.yankPop(text, ring);
    expect(showPoint(text)).toBe("<old|>");
    kills.yankPop(text, ring);
    expect(showPoint(text)).toBe("<new|>");
  });

  it("yanks text with a carriage return and takes back only that", () => {
    const ring = new FakeKillRing();
    ring.push("older");
    ring.push("a\r\n");
    const text = textWithPoint("|!");
    kills.yank(text, ring);
    kills.yankPop(text, ring);
    expect(text.text()).toBe("older!");
    expect(text.point).toBe(5);

    ring.push("a\r\n");
    const atTheEnd = textWithPoint("x|");
    kills.yank(atTheEnd, ring);
    expect(atTheEnd.text()).toBe("xa\n");
    expect(atTheEnd.point).toBe(3);
  });

  it("refuses yank-pop after another command and yank on an empty ring", () => {
    const ring = new FakeKillRing();
    const text = textWithPoint("|");
    expect(() => kills.yank(text, ring)).toThrow("Kill ring is empty");
    ring.push("x");
    kills.yank(text, ring);
    motion.backwardChar(text);
    expect(() => kills.yankPop(text, ring)).toThrow("Previous command was not a yank");
  });

  it("keeps consecutive kills as one entry, so yank-pop reaches the kill before them", () => {
    const ring = new FakeKillRing();
    ring.push("older");
    const text = textWithPoint("|ab\ncd\n");
    kills.killLine(text, ring);
    kills.killLine(text, ring);
    kills.killLine(text, ring);
    expect(ring.entries).toEqual(["ab\ncd", "older"]);
    kills.yank(text, ring);
    kills.yankPop(text, ring);
    expect(showPoint(text)).toBe("older|\n");
  });
});
