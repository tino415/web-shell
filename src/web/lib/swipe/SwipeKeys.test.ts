import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { CompletionResult } from "../../../shared/completion";
import { fakeMachine } from "../../demo/fake-machine";
import { ComposerState, type ComposerServices } from "../composer/composer-state.svelte";
import { keyHeight, lettersLaidOut } from "./key-layout";
import SwipeKeys from "./SwipeKeys.svelte";

const width = 360;
const { centres } = lettersLaidOut(width);
const above = (letter: string, height: number) => ({ x: centres[letter]!.x, y: -height });

let sizeChanged: (entries: { target: Element }[]) => void;

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(heard: typeof sizeChanged) {
        sizeChanged = heard;
      }
      observe() {}
      unobserve() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(width);
  HTMLElement.prototype.setPointerCapture = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function keysOn(line: string, services: Partial<ComposerServices> = {}) {
  const machine = fakeMachine();
  const composer = new ComposerState(
    {
      complete: machine.complete,
      searchHistory: machine.searchHistory,
      onRun: vi.fn(),
      onSave: vi.fn(),
      onForget: vi.fn(),
      ...services,
    },
    { line, timing: { debounceMs: 0, slowMs: 1000 } },
  );
  const onHide = vi.fn();
  const { container, unmount } = render(SwipeKeys, { composer, onHide });
  await vi.waitFor(() => expect(composer.completions.status).not.toBe("waiting"));
  return { composer, onHide, unmount, keys: container.querySelector<HTMLElement>(".keys")! };
}

const finger = (point: { x: number; y: number }, pointerId = 1) => ({
  pointerId,
  button: 0,
  clientX: point.x,
  clientY: point.y,
});

async function swipeAcross(keys: HTMLElement, letters: string) {
  const [first, ...others] = [...letters].map((letter) => centres[letter]!);
  await fireEvent.pointerDown(keys, finger(first!));
  for (const point of others) await fireEvent.pointerMove(keys, finger(point));
  return { at: (others.at(-1) ?? first)! };
}

const row = () => document.querySelector(".words")!.textContent!.replace(/\s+/g, " ").trim();
const wordsInTheRow = () => screen.getAllByRole("button").map((word) => word.textContent!.trim());

describe("the keys", () => {
  test("a lift adds the word, and the row then offers the others", async () => {
    const { composer, keys } = await keysOn("git ");
    const { at } = await swipeAcross(keys, "comit");
    expect(composer.swipePreview?.label).toBe("commit");
    expect(document.querySelector(".word.first")!.textContent!.trim()).toBe("commit");
    expect(composer.line).toBe("git ");

    await fireEvent.pointerUp(keys, finger(at));
    await vi.waitFor(() => expect(composer.line).toBe("git commit "));
    expect(composer.swipePreview).toBeNull();
    await vi.waitFor(() => expect(row()).toMatch(/^or |^⌫ takes the word back$/));
  });

  test("a tap types its letter and one that ends on another key types nothing", async () => {
    const { composer, keys } = await keysOn("git ");
    await fireEvent.pointerDown(keys, finger(centres.c!));
    await fireEvent.pointerUp(keys, finger(centres.c!));
    expect(composer.line).toBe("git c");
    expect(wordsInTheRow()).toContain("checkout");

    const signs = { x: 18, y: 3.5 * keyHeight };
    await fireEvent.pointerDown(keys, finger(signs));
    await fireEvent.pointerUp(keys, finger({ x: signs.x + 100, y: signs.y }));
    expect(composer.line).toBe("git c");
  });

  test("a tap on the hide key hides the keys once and leaves the line as it is", async () => {
    const { composer, onHide, keys } = await keysOn("git c");
    const hide = { x: 9.25 * (width / 10), y: 3.5 * keyHeight };
    await fireEvent.pointerDown(keys, finger(hide));
    expect(onHide).not.toHaveBeenCalled();
    await fireEvent.pointerUp(keys, finger(hide));
    expect(onHide).toHaveBeenCalledOnce();
    expect(composer.line).toBe("git c");
  });

  test("the lift's own point decides whether a swipe cancels", async () => {
    const { composer, keys } = await keysOn("git ");
    await swipeAcross(keys, "comit");
    await fireEvent.pointerUp(keys, finger(above("t", 61)));
    await Promise.resolve();
    expect(composer.line).toBe("git ");
    expect(wordsInTheRow()).toContain("commit");
  });

  test("a finger above the row says that a lift cancels, and drops the preview", async () => {
    const { composer, keys } = await keysOn("git ");
    await swipeAcross(keys, "comit");
    await fireEvent.pointerMove(keys, finger(above("t", 80)));
    expect(row()).toBe("Lift to cancel: the line stays as it is");
    expect(composer.swipePreview).toBeNull();
  });

  test("a swipe that fits nothing says so until the next touch", async () => {
    const { composer, keys } = await keysOn("git ");
    const { at } = await swipeAcross(keys, "zaq");
    expect(row()).toBe("No offered word fits yet");
    await fireEvent.pointerUp(keys, finger(at));
    await vi.waitFor(() => expect(row()).toBe("No offered word fits that swipe"));
    expect(composer.line).toBe("git ");
    await fireEvent.pointerDown(keys, finger(centres.c!));
    expect(wordsInTheRow()).toContain("commit");
  });

  test("a touch taken away picks nothing, and a second finger is not heard", async () => {
    const { composer, keys } = await keysOn("git ");
    const { at } = await swipeAcross(keys, "comit");
    await fireEvent.pointerUp(keys, finger(at, 2));
    expect(composer.swipePreview?.label).toBe("commit");
    await fireEvent.pointerCancel(keys, finger(at));
    expect(composer.swipePreview).toBeNull();
    expect(composer.line).toBe("git ");
  });

  test("leaving the page drops the preview", async () => {
    const { composer, keys, unmount } = await keysOn("git ");
    await swipeAcross(keys, "comit");
    unmount();
    expect(composer.swipePreview).toBeNull();
  });

  test("keys that are hidden during a swipe let go of it", async () => {
    const { composer, keys } = await keysOn("git ");
    const { at } = await swipeAcross(keys, "comit");
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(0);
    sizeChanged([{ target: keys }]);
    await vi.waitFor(() => expect(composer.swipePreview).toBeNull());
    await fireEvent.pointerUp(keys, finger(at));
    expect(composer.line).toBe("git ");
  });

  test("a second swipe that is taken away leaves the offered words in the row", async () => {
    const { composer, keys } = await keysOn("");
    const { at } = await swipeAcross(keys, "git");
    await fireEvent.pointerUp(keys, finger(at));
    await vi.waitFor(() => expect(composer.line).toBe("git "));
    await vi.waitFor(() => expect(composer.offer?.exact).toBe(true));
    await swipeAcross(keys, "comit");
    await fireEvent.pointerCancel(keys, finger(centres.t!));
    expect(composer.line).toBe("git ");
    expect(wordsInTheRow()).toContain("commit");
  });

  test("a swipe the machine did not answer says so until it answers", async () => {
    const machine = fakeMachine();
    let connected = true;
    const { composer, keys } = await keysOn("git ", {
      complete: (request) =>
        connected ? machine.complete(request) : Promise.reject(new Error("no session")),
    });
    connected = false;
    composer.typeOnKeys("c");
    const { at } = await swipeAcross(keys, "comit");
    await fireEvent.pointerUp(keys, finger(at));
    await vi.waitFor(() => expect(row()).toBe("No suggestions right now. Try again"));
    connected = true;
    composer.retry();
    await vi.waitFor(() => expect(wordsInTheRow()).toContain("commit"));
  });

  test("the row says what to do when nothing is offered", async () => {
    const nothing = async (): Promise<CompletionResult> => ({
      replaceStart: 0,
      replaceEnd: 0,
      candidates: [],
      truncated: false,
    });
    const { composer } = await keysOn("", { complete: nothing });
    expect(row()).toBe("Nothing is offered here: type a word, or use Text");
    composer.typeOnKeys("x");
    await vi.waitFor(() =>
      expect(row()).toBe("Nothing offered starts like this: space ends the word"),
    );
  });

  test("the row says when the machine did not answer", async () => {
    await keysOn("", { complete: () => Promise.reject(new Error("no session")) });
    expect(row()).toBe("No suggestions right now. Try again");
  });
});
