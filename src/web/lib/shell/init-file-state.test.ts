import { describe, expect, it, vi } from "vitest";
import { TextBuffer } from "../text/text-buffer.svelte";
import { initFileStatus, InitFileState } from "./init-file-state.svelte";

const SOURCE = "(defvar mine t)\n";
const SKIPPED = "Init file skipped: it did not finish last time. Load tries it again.";

const load = vi.fn(async () => {});
const showWhereItStopped = vi.fn();

function onDisk(text = SOURCE): TextBuffer {
  return new TextBuffer({ text, modifiedMs: 1 });
}

function notOnDisk(text: string): TextBuffer {
  return new TextBuffer({ text });
}

function changed(): TextBuffer {
  const text = onDisk();
  text.replace(0, 0, ";");
  return text;
}

function loaded(source = SOURCE): InitFileState {
  const state = new InitFileState();
  state.loadEnded(source, undefined);
  return state;
}

function stopped(text: string, line?: number): InitFileState {
  const state = new InitFileState();
  state.loadEnded(SOURCE, { text, line });
  return state;
}

function skipped(): InitFileState {
  const state = new InitFileState();
  state.skipped(SOURCE, SKIPPED);
  return state;
}

function lineOf(state: InitFileState, text: TextBuffer, isLoading = false) {
  const status = initFileStatus(state, text, isLoading, { load, showWhereItStopped });
  return [status.words, status.tone, status.button?.label];
}

const fault = "init.lisp:3: Symbol's function definition is void: define-kye";

describe("what the line says about the init file", () => {
  it.each([
    ["while a load is running", loaded(), changed(), true, ["Loading…", "plain", undefined]],
    [
      "with no file on disk and an empty buffer",
      new InitFileState(),
      notOnDisk(""),
      false,
      ["No init file yet", "plain", undefined],
    ],
    [
      "with unsaved changes",
      loaded(),
      changed(),
      false,
      ["Not saved · not loaded", "plain", "Save and load"],
    ],
    [
      "with no file on disk",
      new InitFileState(),
      notOnDisk(SOURCE),
      false,
      ["Not saved · not loaded", "plain", "Save and load"],
    ],
    [
      "for the text skipped at the start",
      skipped(),
      onDisk(),
      false,
      ["Skipped at start: it did not finish", "bad", "Load"],
    ],
    [
      "for the text a fault stopped",
      stopped(fault, 3),
      onDisk(),
      false,
      ["Stopped at line 3: Symbol's function definition is void: define-kye", "bad", "Load again"],
    ],
    [
      "for a fault that names no line",
      stopped("init.lisp: Quit"),
      onDisk(),
      false,
      ["Stopped: Quit", "bad", "Load again"],
    ],
    [
      "for the text loaded last without a fault",
      loaded(),
      onDisk(),
      false,
      ["Loaded · runs at every start", "good", undefined],
    ],
    [
      "for a saved text that never ran",
      new InitFileState(),
      onDisk(),
      false,
      ["Saved · not loaded", "plain", "Load"],
    ],
    [
      "for a saved text other than the one that ran",
      loaded("(other)"),
      onDisk(),
      false,
      ["Saved · not loaded", "plain", "Load"],
    ],
  ])("is right %s", (_when, state, text, isLoading, expected) => {
    expect(lineOf(state, text, isLoading)).toEqual(expected);
  });

  it("leads to the fault from a stopped load alone", () => {
    const acts = { load, showWhereItStopped };
    initFileStatus(stopped(fault, 3), onDisk(), false, acts).reveal!();
    expect(showWhereItStopped).toHaveBeenCalledTimes(1);
    expect(initFileStatus(skipped(), onDisk(), false, acts).reveal).toBeUndefined();
  });

  it("holds nothing of the last load once another begins", () => {
    const state = loaded();
    state.loadBegins();
    expect(lineOf(state, onDisk())).toEqual(["Saved · not loaded", "plain", "Load"]);
    const after = stopped(fault, 3);
    after.loadBegins();
    expect(after.lastFailed).toBeUndefined();
  });
});
