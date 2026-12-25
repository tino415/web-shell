import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { doubleClickMs, WordPick, type TappedWord } from "./word-pick.svelte";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function tapped(text: string, withMouse: boolean): TappedWord {
  return {
    word: { text, start: 0, end: text.length, parts: [] },
    withMouse,
    box: () => undefined,
  };
}

describe("WordPick", () => {
  test("a touch picks at once", () => {
    const pick = new WordPick();
    const onPicked = vi.fn();
    pick.pick(tapped("a", false), onPicked);
    expect(pick.current?.text).toBe("a");
    expect(onPicked).toHaveBeenCalledOnce();
  });

  test("a mouse click picks once a second click can no longer follow", () => {
    const pick = new WordPick();
    pick.pick(tapped("a", true), () => {});
    vi.advanceTimersByTime(doubleClickMs - 1);
    expect(pick.current).toBeUndefined();
    vi.advanceTimersByTime(1);
    expect(pick.current?.text).toBe("a");
  });

  test("a press on the open row takes the word that waits", () => {
    const pick = new WordPick();
    pick.pick(tapped("a", false), () => {});
    pick.pick(tapped("b", true), () => {});
    expect(pick.current?.text).toBe("a");
    pick.finishWaiting();
    expect(pick.current?.text).toBe("b");
  });

  test("only the last of two waiting words is picked, once", () => {
    const pick = new WordPick();
    const onFirst = vi.fn();
    const onSecond = vi.fn();
    pick.pick(tapped("a", true), onFirst);
    pick.pick(tapped("b", true), onSecond);
    pick.finishWaiting();
    vi.runAllTimers();
    expect(onFirst).not.toHaveBeenCalled();
    expect(onSecond).toHaveBeenCalledOnce();
  });

  test("a word is settled on until another is picked or waits", () => {
    const pick = new WordPick();
    const first = tapped("a", false);
    pick.pick(first, () => {});
    expect(pick.isSettledOn(first.word)).toBe(true);
    pick.pick(tapped("b", true), () => {});
    expect(pick.isSettledOn(first.word)).toBe(false);
    pick.finishWaiting();
    expect(pick.isSettledOn(first.word)).toBe(false);
  });

  test("closing drops the word that waits", () => {
    const pick = new WordPick();
    pick.pick(tapped("a", true), () => {});
    pick.close();
    vi.runAllTimers();
    expect(pick.current).toBeUndefined();
  });
});
