import { describe, expect, it } from "vitest";
import { startEditor } from "../kernel";
import { parseKeySequence } from "../kernel/keys";
import { MemorySession } from "../kernel/test-support";
import { textFeature } from "../text";
import { createFakeMachine } from "../text/fake-machine";
import { MemoryStyleStore } from "./fake-editor.svelte";
import { diagramFeature } from "./index";

async function keymapNamed(name: string) {
  const features = [
    textFeature({ machine: createFakeMachine().machine }),
    diagramFeature({ styles: new MemoryStyleStore() }),
  ];
  const editor = await startEditor({ session: new MemorySession() }, features);
  const keymap = editor.keymapNamed(name);
  if (!keymap) throw new Error(`no ${name}`);
  return keymap;
}

describe("the keys of a diagram", () => {
  it("fold with f and leave TAB to move between the buttons", async () => {
    const keymap = await keymapNamed("diagram-mode-map");
    expect(keymap.lookup(parseKeySequence("f"))).toEqual({
      kind: "command",
      command: "toggle-fold",
    });
    expect(keymap.lookup(parseKeySequence("TAB"))).toEqual({ kind: "unbound" });
  });

  it.each([
    ["lisp-mode-map", "C-c C-d", "show-as-diagram"],
    ["init-file-mode-map", "C-c C-d", "show-as-diagram"],
    ["diagram-mode-map", "C-c C-d", "show-as-text"],
    ["diagram-mode-map", "q", "show-as-text"],
    ["diagram-mode-map", "v", "switch-diagram-style"],
    ["diagram-mode-map", "a", "add-to-diagram"],
  ])("lead in and out: %s %s runs %s", async (map, key, command) => {
    const keymap = await keymapNamed(map);
    expect(keymap.lookup(parseKeySequence(key))).toEqual({ kind: "command", command });
  });

  it.each(["r", "C-c C-c", "C-M-x"])("run nothing with %s", async (key) => {
    const keymap = await keymapNamed("diagram-mode-map");
    expect(keymap.lookup(parseKeySequence(key))).toEqual({ kind: "unbound" });
  });
});
