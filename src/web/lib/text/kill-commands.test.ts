import { StateEffect } from "@codemirror/state";
import { afterEach, describe, expect, it } from "vitest";
import { BoundedKillRing } from "../kernel/kill-ring";
import { FakeKillRing } from "./fake-editor";
import * as kills from "./kill-commands";
import * as motion from "./motion-commands";
import { showPoint, textWithPoint } from "./test-text";
import { TextBuffer } from "./text-buffer.svelte";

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

  it("refuses cut-to-line-end at the end of the buffer", () => {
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

  it("keeps the last kill when there is nothing to kill", () => {
    const clipboard: string[] = [];
    const ring = new BoundedKillRing((text) => clipboard.push(text));
    ring.push("kept");
    const text = textWithPoint("on|e");
    text.setMark();
    kills.killRegion(text, ring);
    expect(text.markActive).toBe(false);
    text.setMark();
    kills.killRingSave(text, ring);
    expect(text.markActive).toBe(false);
    kills.killWord(textWithPoint("one|"), ring);
    kills.backwardKillWord(textWithPoint("|one"), ring);
    expect(clipboard).toEqual(["kept"]);
    expect(ring.current()).toBe("kept");
  });

  it("refuses paste-older after a kill of nothing", () => {
    const ring = new FakeKillRing();
    ring.push("older");
    ring.push("newer");
    const text = textWithPoint("|");
    kills.yank(text, ring);
    kills.killWord(text, ring);
    expect(() => kills.yankPop(text, ring)).toThrow("The last command was not a paste");
  });

  it("joins two kills with a kill of nothing between them", () => {
    const ring = new FakeKillRing();
    const text = textWithPoint("|one two");
    kills.killWord(text, ring);
    kills.backwardKillWord(text, ring);
    kills.killWord(text, ring);
    expect(ring.entries).toEqual(["one two"]);
  });

  it("joins a cut-to-line-end to the cut before it", () => {
    const ring = new BoundedKillRing();
    const text = textWithPoint("|one two\nthree");
    text.setMark();
    text.moveTo(4);
    kills.killRegion(text, ring);
    kills.killLine(text, ring);
    expect(ring.current()).toBe("one two");
  });

  it("yanks the last kill and cycles older ones with paste-older", () => {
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

  it("refuses paste-older after another command and yank on an empty ring", () => {
    const ring = new FakeKillRing();
    const text = textWithPoint("|");
    expect(() => kills.yank(text, ring)).toThrow("Kill ring is empty");
    ring.push("x");
    kills.yank(text, ring);
    motion.backwardChar(text);
    expect(() => kills.yankPop(text, ring)).toThrow("The last command was not a paste");
  });

  describe("in a view", () => {
    let text: TextBuffer;
    let ring: FakeKillRing;

    function attach(contents: string): void {
      text = new TextBuffer({ text: contents });
      ring = new FakeKillRing();
      text.attach(document.createElement("div"), []);
    }

    afterEach(() => text.detach());

    function changeNothingAsTheParserDoes(): void {
      text.editorView!.dispatch({ effects: StateEffect.define<null>().of(null) });
    }

    it("joins two kills with a transaction of the parser between them", () => {
      attach("one\ntwo");
      kills.killLine(text, ring);
      changeNothingAsTheParserDoes();
      kills.killLine(text, ring);
      expect(ring.entries).toEqual(["one\n"]);
    });

    it("joins two kills when the language of the file loads between them", () => {
      attach("one\ntwo");
      kills.killLine(text, ring);
      text.setLanguage([]);
      kills.killLine(text, ring);
      expect(ring.entries).toEqual(["one\n"]);
    });

    it("takes paste-older after a yank and a transaction of the parser", () => {
      attach("");
      ring.push("older");
      ring.push("newer");
      kills.yank(text, ring);
      changeNothingAsTheParserDoes();
      kills.yankPop(text, ring);
      expect(text.text()).toBe("older");
    });

    it.each([
      ["recenter", () => motion.recenter(text)],
      ["leaving the buffer", () => text.detach()],
    ])("starts a new kill after %s", (_, between) => {
      attach("one\ntwo");
      kills.killLine(text, ring);
      between();
      kills.killLine(text, ring);
      expect(ring.entries).toEqual(["\n", "one"]);
    });
  });

  it("keeps consecutive kills as one entry, so paste-older reaches the kill before them", () => {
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
