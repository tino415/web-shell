import { describe, expect, it } from "vitest";
import {
  formatKeySequence,
  isPrintable,
  keyStrokeOfCharacter,
  keyStrokeOfEvent,
  parseKeySequence,
  terminalBytesOfKeyStroke,
  withModifiers,
  type KeyEventLike,
} from "./keys";

describe("parseKeySequence", () => {
  it.each([
    ["C-x C-f", ["C-x", "C-f"]],
    ["  M-x  ", ["M-x"]],
    ["", []],
    ["a", ["a"]],
    ["A", ["A"]],
    ["RET", ["RET"]],
    ["S-TAB", ["S-TAB"]],
    ["S-<left>", ["S-<left>"]],
    ["M-<", ["M-<"]],
    ["C-_", ["C-_"]],
    ["C--", ["C--"]],
    ["-", ["-"]],
    ["s", ["s"]],
    ["s-a", ["s-a"]],
    ["M-C-x", ["C-M-x"]],
    ["s-S-M-C-<up>", ["C-M-S-s-<up>"]],
    ["C-A", ["C-S-a"]],
    ["M-F", ["M-S-f"]],
    ["S-a", ["A"]],
    ["<f1> <f12>", ["<f1>", "<f12>"]],
    ["C-x ESC f", ["C-x", "ESC", "f"]],
  ])("reads %j", (text, expected) => {
    expect(parseKeySequence(text)).toEqual(expected);
  });

  it.each(["C-", "foo", "<f13>", "<bogus>", "C-xy", "ret"])("throws on %j", (text) => {
    expect(() => parseKeySequence(text)).toThrow(`Malformed key: ${text}`);
  });
});

describe("formatKeySequence", () => {
  it.each([
    [["C-x", "C-f"], "C-x C-f"],
    [[], ""],
    [["M-<"], "M-<"],
  ])("prints %j", (keys, expected) => {
    expect(formatKeySequence(keys)).toBe(expected);
  });

  it("round-trips through parseKeySequence", () => {
    const text = "C-x 4 C-f M-S-f <prior> SPC";
    expect(formatKeySequence(parseKeySequence(text))).toBe(text);
  });
});

describe("keyStrokeOfEvent", () => {
  const plain: KeyEventLike = {
    key: "",
    code: "",
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    shiftKey: false,
  };

  it.each<[string, Partial<KeyEventLike>, string | undefined]>([
    ["a letter", { key: "a", code: "KeyA" }, "a"],
    ["a shifted letter", { key: "A", code: "KeyA", shiftKey: true }, "A"],
    ["a capitals-lock letter", { key: "A", code: "KeyA" }, "A"],
    ["control and a letter", { key: "a", code: "KeyA", ctrlKey: true }, "C-a"],
    [
      "control, shift and a letter",
      { key: "A", code: "KeyA", ctrlKey: true, shiftKey: true },
      "C-S-a",
    ],
    ["control, capitals lock and a letter", { key: "A", code: "KeyA", ctrlKey: true }, "C-a"],
    ["a Mac Option+f", { key: "ƒ", code: "KeyF", altKey: true }, "M-f"],
    ["a Mac Option+Shift+f", { key: "Ï", code: "KeyF", altKey: true, shiftKey: true }, "M-S-f"],
    ["a Mac Option+e dead key", { key: "Dead", code: "KeyE", altKey: true }, "M-e"],
    ["Alt with a digit", { key: "¡", code: "Digit1", altKey: true }, "M-1"],
    ["Alt with shifted comma", { key: "¯", code: "Comma", altKey: true, shiftKey: true }, "M-<"],
    ["Alt with shifted period", { key: "˘", code: "Period", altKey: true, shiftKey: true }, "M->"],
    ["Alt with a code outside the table", { key: "5", code: "Numpad5", altKey: true }, "M-5"],
    ["control and alt", { key: "x", code: "KeyX", ctrlKey: true, altKey: true }, "C-M-x"],
    ["Command and a letter", { key: "s", code: "KeyS", metaKey: true }, "s-s"],
    ["shifted punctuation", { key: "<", code: "Comma", shiftKey: true }, "<"],
    [
      "control and shifted minus",
      { key: "_", code: "Minus", ctrlKey: true, shiftKey: true },
      "C-_",
    ],
    ["control and space", { key: " ", code: "Space", ctrlKey: true }, "C-SPC"],
    ["space", { key: " ", code: "Space" }, "SPC"],
    ["Enter", { key: "Enter", code: "Enter" }, "RET"],
    ["Tab", { key: "Tab", code: "Tab" }, "TAB"],
    ["Shift+Tab", { key: "Tab", code: "Tab", shiftKey: true }, "S-TAB"],
    ["Escape", { key: "Escape", code: "Escape" }, "ESC"],
    ["Backspace", { key: "Backspace", code: "Backspace" }, "DEL"],
    ["Delete", { key: "Delete", code: "Delete" }, "<delete>"],
    ["ArrowUp", { key: "ArrowUp", code: "ArrowUp" }, "<up>"],
    ["Shift+ArrowLeft", { key: "ArrowLeft", code: "ArrowLeft", shiftKey: true }, "S-<left>"],
    ["Alt+ArrowRight", { key: "ArrowRight", code: "ArrowRight", altKey: true }, "M-<right>"],
    ["PageUp", { key: "PageUp", code: "PageUp" }, "<prior>"],
    ["PageDown", { key: "PageDown", code: "PageDown" }, "<next>"],
    ["Home", { key: "Home", code: "Home" }, "<home>"],
    ["End", { key: "End", code: "End" }, "<end>"],
    ["Insert", { key: "Insert", code: "Insert" }, "<insert>"],
    ["F5", { key: "F5", code: "F5" }, "<f5>"],
    ["a bare Shift", { key: "Shift", code: "ShiftLeft", shiftKey: true }, undefined],
    ["a bare Control", { key: "Control", code: "ControlLeft", ctrlKey: true }, undefined],
    ["a bare Alt", { key: "Alt", code: "AltLeft", altKey: true }, undefined],
    ["a bare Meta", { key: "Meta", code: "MetaLeft", metaKey: true }, undefined],
    ["a soft-keyboard Unidentified", { key: "Unidentified", code: "" }, undefined],
    ["a soft-keyboard Process", { key: "Process", code: "" }, undefined],
    ["a Dead key", { key: "Dead", code: "Quote" }, undefined],
    ["a composing key", { key: "a", code: "KeyA", isComposing: true }, undefined],
    ["a media key", { key: "AudioVolumeUp", code: "AudioVolumeUp" }, undefined],
  ])("maps %s", (_, event, expected) => {
    expect(keyStrokeOfEvent({ ...plain, ...event })).toBe(expected);
  });
});

describe("keyStrokeOfCharacter", () => {
  it.each<[string, boolean, boolean, string]>([
    ["x", true, false, "C-x"],
    ["f", false, true, "M-f"],
    ["x", true, true, "C-M-x"],
    ["X", true, false, "C-S-x"],
    ["<", false, true, "M-<"],
    [" ", true, false, "C-SPC"],
    ["\n", false, false, "RET"],
    ["a", false, false, "a"],
  ])("types %j with control %s and meta %s", (character, control, meta, expected) => {
    expect(keyStrokeOfCharacter(character, { control, meta })).toBe(expected);
  });
});

describe("withModifiers", () => {
  it.each<[string, boolean, boolean, string]>([
    ["<up>", false, true, "M-<up>"],
    ["C-x", false, true, "C-M-x"],
    ["M-f", true, false, "C-M-f"],
    ["M-f", false, true, "M-f"],
    ["S-TAB", true, false, "C-S-TAB"],
    ["A", false, true, "M-S-a"],
    ["a", false, false, "a"],
  ])("adds to %j control %s and meta %s", (stroke, control, meta, expected) => {
    expect(withModifiers(stroke, { control, meta })).toBe(expected);
  });
});

describe("terminalBytesOfKeyStroke", () => {
  it.each<[string, string | undefined]>([
    ["C-a", "\x01"],
    ["C-z", "\x1a"],
    ["C-SPC", "\x00"],
    ["C-@", "\x00"],
    ["C-[", "\x1b"],
    ["C-\\", "\x1c"],
    ["C-]", "\x1d"],
    ["C-^", "\x1e"],
    ["C-_", "\x1f"],
    ["RET", "\r"],
    ["TAB", "\t"],
    ["ESC", "\x1b"],
    ["DEL", "\x7f"],
    ["<up>", "\x1b[A"],
    ["<down>", "\x1b[B"],
    ["<right>", "\x1b[C"],
    ["<left>", "\x1b[D"],
    ["<home>", "\x1b[H"],
    ["<end>", "\x1b[F"],
    ["<prior>", "\x1b[5~"],
    ["<next>", "\x1b[6~"],
    ["<delete>", "\x1b[3~"],
    ["<insert>", "\x1b[2~"],
    ["S-TAB", "\x1b[Z"],
    ["<f1>", "\x1bOP"],
    ["<f4>", "\x1bOS"],
    ["<f5>", "\x1b[15~"],
    ["<f12>", "\x1b[24~"],
    ["M-x", "\x1bx"],
    ["M-<", "\x1b<"],
    ["C-M-f", "\x1b\x06"],
    ["M-<up>", "\x1b[1;3A"],
    ["S-<left>", "\x1b[1;2D"],
    ["C-<up>", "\x1b[1;5A"],
    ["C-<right>", "\x1b[1;5C"],
    ["C-<down>", "\x1b[1;5B"],
    ["S-<home>", "\x1b[1;2H"],
    ["C-<end>", "\x1b[1;5F"],
    ["M-S-<up>", "\x1b[1;4A"],
    ["C-S-<left>", "\x1b[1;6D"],
    ["C-M-<right>", "\x1b[1;7C"],
    ["C-M-S-<down>", "\x1b[1;8B"],
    ["a", "a"],
    ["A", "A"],
    ["é", "é"],
    ["SPC", " "],
    ["C-1", undefined],
    ["C-S-a", undefined],
    ["s-<up>", undefined],
    ["s-a", undefined],
    ["M-s-a", undefined],
  ])("sends %j", (stroke, expected) => {
    expect(terminalBytesOfKeyStroke(stroke)).toBe(expected);
  });
});

describe("terminalBytesOfKeyStroke in application cursor mode", () => {
  it.each<[string, string | undefined]>([
    ["<up>", "\x1bOA"],
    ["<down>", "\x1bOB"],
    ["<right>", "\x1bOC"],
    ["<left>", "\x1bOD"],
    ["<home>", "\x1bOH"],
    ["<end>", "\x1bOF"],
    ["M-<up>", "\x1b[1;3A"],
    ["C-<left>", "\x1b[1;5D"],
    ["<prior>", "\x1b[5~"],
    ["RET", "\r"],
    ["a", "a"],
  ])("sends %j", (stroke, expected) => {
    expect(terminalBytesOfKeyStroke(stroke, "application")).toBe(expected);
  });
});

describe("isPrintable", () => {
  it.each<[string, boolean]>([
    ["a", true],
    ["A", true],
    ["<", true],
    ["-", true],
    ["SPC", true],
    ["é", true],
    ["C-a", false],
    ["M-<", false],
    ["RET", false],
    ["<up>", false],
    ["S-TAB", false],
  ])("%j is %s", (stroke, expected) => {
    expect(isPrintable(stroke)).toBe(expected);
  });
});
