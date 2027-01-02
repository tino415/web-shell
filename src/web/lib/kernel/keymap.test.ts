import { describe, expect, it, vi } from "vitest";
import { bindingsAfter, Keymap, lookupKey, whereIs, type KeyLookup } from "./keymap";

function commandOf(lookup: KeyLookup): string | undefined {
  return lookup.kind === "command" ? lookup.command : undefined;
}

function summary(lookup: KeyLookup): string {
  return lookup.kind === "command" ? lookup.command : lookup.kind;
}

describe("Keymap.bind and lookup", () => {
  it("makes the prefix maps on the way", () => {
    const global = new Keymap("global");
    global.bind("C-x C-f", "find-file");
    expect(summary(global.lookup(["C-x"]))).toBe("prefix");
    expect(commandOf(global.lookup(["C-x", "C-f"]))).toBe("find-file");
  });

  it("accepts a sequence and normalizes its strokes", () => {
    const global = new Keymap("global");
    global.bind(["C-x", "C-A"], "upcase");
    expect(commandOf(global.lookup(["C-x", "C-S-a"]))).toBe("upcase");
  });

  it.each([
    [["C-x", "C-f", "a"], "unbound"],
    [["C-y"], "unbound"],
    [[], "unbound"],
  ])("answers %j with %s", (keys, expected) => {
    const global = new Keymap("global");
    global.bind("C-x C-f", "find-file");
    expect(summary(global.lookup(keys))).toBe(expected);
  });

  it("replaces a prefix when a command is bound to its key", () => {
    const global = new Keymap("global");
    global.bind("C-x C-f", "find-file");
    global.bind("C-x", "kill-region");
    expect(commandOf(global.lookup(["C-x"]))).toBe("kill-region");
    expect(summary(global.lookup(["C-x", "C-f"]))).toBe("unbound");
  });

  it("replaces a command with a prefix when binding below it", () => {
    const global = new Keymap("global");
    global.bind("C-c", "mode-specific");
    global.bind("C-c a", "agenda");
    expect(summary(global.lookup(["C-c"]))).toBe("prefix");
    expect(commandOf(global.lookup(["C-c", "a"]))).toBe("agenda");
  });

  it("throws on an empty sequence", () => {
    expect(() => new Keymap("global").bind("", "nothing")).toThrow(
      "Cannot bind an empty key sequence",
    );
  });
});

describe("Keymap.unbind", () => {
  it("removes a binding and the prefix maps it leaves empty", () => {
    const global = new Keymap("global");
    global.bind("C-x C-f", "find-file");
    global.bind("C-x C-s", "save-buffer");
    global.unbind("C-x C-f");
    expect(summary(global.lookup(["C-x", "C-f"]))).toBe("unbound");
    expect(commandOf(global.lookup(["C-x", "C-s"]))).toBe("save-buffer");
    global.unbind(["C-x", "C-s"]);
    expect(summary(global.lookup(["C-x"]))).toBe("unbound");
  });

  it("ignores a sequence that is not bound", () => {
    const global = new Keymap("global");
    global.bind("a", "self-insert");
    global.unbind("a b c");
    expect(commandOf(global.lookup(["a"]))).toBe("self-insert");
  });
});

describe("Keymap.entries", () => {
  it("lists the command bindings of this map alone with full sequences", () => {
    const parent = new Keymap("parent");
    parent.bind("C-g", "keyboard-quit");
    const child = new Keymap("child", parent);
    child.bind("C-x C-f", "find-file");
    child.bind("M-x", "execute-extended-command");
    expect(child.entries()).toEqual([
      { key: "C-f", keys: ["C-x", "C-f"], target: { kind: "command", command: "find-file" } },
      {
        key: "M-x",
        keys: ["M-x"],
        target: { kind: "command", command: "execute-extended-command" },
      },
    ]);
  });
});

describe("Keymap parents", () => {
  function family() {
    const parent = new Keymap("parent");
    parent.bind("C-g", "keyboard-quit");
    parent.bind("C-x C-f", "find-file");
    parent.bind("C-x C-s", "save-buffer");
    parent.bind("C-c", "parent-command");
    const child = new Keymap("child", parent);
    child.bind("C-x C-s", "child-save");
    child.bind("C-x k", "kill-buffer");
    child.bind("C-c x", "child-prefix-command");
    return child;
  }

  it.each([
    [["C-g"], "keyboard-quit"],
    [["C-x", "C-f"], "find-file"],
    [["C-x", "C-s"], "child-save"],
    [["C-x", "k"], "kill-buffer"],
    [["C-c"], "prefix"],
    [["C-c", "x"], "child-prefix-command"],
  ])("finds %j as %s", (keys, expected) => {
    expect(summary(family().lookup(keys))).toBe(expected);
  });

  it("merges a prefix of the child with the same prefix of the parent", () => {
    const prefix = family().lookup(["C-x"]);
    if (prefix.kind !== "prefix") throw new Error("expected a prefix");
    expect(commandOf(prefix.keymap.lookup(["C-s"]))).toBe("child-save");
    expect(commandOf(prefix.keymap.lookup(["C-f"]))).toBe("find-file");
  });

  it("lets a child command shadow a parent prefix", () => {
    const parent = new Keymap("parent");
    parent.bind("C-x C-f", "find-file");
    const child = new Keymap("child", parent);
    child.bind("C-x", "child-command");
    expect(commandOf(child.lookup(["C-x"]))).toBe("child-command");
    expect(summary(child.lookup(["C-x", "C-f"]))).toBe("unbound");
  });
});

describe("lookupKey", () => {
  function activeMaps() {
    const minibuffer = new Keymap("minibuffer");
    minibuffer.bind("RET", "exit-minibuffer");
    minibuffer.bind("C-x m", "minibuffer-x-m");
    const mode = new Keymap("mode");
    mode.bind("C-c C-c", "mode-compile");
    mode.bind("C-x C-s", "mode-save");
    mode.bind("C-g", "mode-quit");
    const global = new Keymap("global");
    global.bind("RET", "newline");
    global.bind("C-g", "keyboard-quit");
    global.bind("C-x C-s", "save-buffer");
    global.bind("C-x C-f", "find-file");
    global.bind("C-c", "global-c");
    global.bind("M-x", "execute-extended-command");
    global.bind("C-x M-f", "find-file-other");
    return [minibuffer, mode, global];
  }

  it.each([
    [["RET"], "exit-minibuffer"],
    [["C-g"], "mode-quit"],
    [["C-x", "C-s"], "mode-save"],
    [["C-x", "C-f"], "find-file"],
    [["C-x", "m"], "minibuffer-x-m"],
    [["C-x"], "prefix"],
    [["C-c"], "prefix"],
    [["C-c", "C-c"], "mode-compile"],
    [["C-v"], "unbound"],
    [[], "unbound"],
  ])("finds %j as %s", (keys, expected) => {
    expect(summary(lookupKey(activeMaps(), keys))).toBe(expected);
  });

  it("answers a prefix whose keymap merges the maps, earlier maps winning", () => {
    const prefix = lookupKey(activeMaps(), ["C-x"]);
    if (prefix.kind !== "prefix") throw new Error("expected a prefix");
    expect(commandOf(prefix.keymap.lookup(["C-s"]))).toBe("mode-save");
    expect(commandOf(prefix.keymap.lookup(["C-f"]))).toBe("find-file");
    expect(commandOf(prefix.keymap.lookup(["m"]))).toBe("minibuffer-x-m");
  });

  it("is unbound with no maps", () => {
    expect(summary(lookupKey([], ["C-x"]))).toBe("unbound");
  });

  describe("ESC as the meta prefix", () => {
    it.each([
      [["ESC", "x"], "execute-extended-command"],
      [["C-x", "ESC", "f"], "find-file-other"],
      [["ESC", "y"], "unbound"],
      [["ESC"], "prefix"],
      [["C-x", "ESC"], "prefix"],
      [["C-c", "C-c", "ESC"], "unbound"],
    ])("finds %j as %s", (keys, expected) => {
      expect(summary(lookupKey(activeMaps(), keys))).toBe(expected);
    });

    it("prefers a binding of ESC as written", () => {
      const global = new Keymap("global");
      global.bind("M-x", "execute-extended-command");
      global.bind("ESC x", "escape-x");
      expect(commandOf(lookupKey([global], ["ESC", "x"]))).toBe("escape-x");
    });

    it("finds a long run of bound keys after ESC without reading it every way", () => {
      const global = new Keymap("global-map");
      const presses = 8;
      global.bind(Array(presses).fill("M-x").join(" "), "far");
      const targetOf = vi.spyOn(global, "targetOf");
      const keys = Array(presses).fill(["ESC", "x"]).flat();
      expect(commandOf(lookupKey([global], keys))).toBe("far");
      expect(targetOf.mock.calls.length).toBeLessThan(100);
    });

    it("finds a control-meta binding after ESC", () => {
      const global = new Keymap("global");
      global.bind("C-M-f", "forward-sexp");
      expect(commandOf(lookupKey([global], ["ESC", "C-f"]))).toBe("forward-sexp");
    });

    it("lists the meta bindings after a lone ESC without their meta", () => {
      const global = new Keymap("global");
      global.bind("M-x", "execute-extended-command");
      global.bind("M-F", "forward-word-select");
      global.bind("C-M-f", "forward-sexp");
      global.bind("C-a", "beginning-of-line");
      expect(
        bindingsAfter([global], ["ESC"]).map((binding) => [binding.key, binding.keys]),
      ).toEqual([
        ["C-f", ["ESC", "C-f"]],
        ["F", ["ESC", "F"]],
        ["x", ["ESC", "x"]],
      ]);
    });
  });
});

describe("bindingsAfter", () => {
  it("lists what follows a prefix, each key once, earlier map winning, sorted for a person", () => {
    const mode = new Keymap("mode");
    mode.bind("C-x C-s", "mode-save");
    mode.bind("C-x b", "mode-switch");
    const global = new Keymap("global");
    global.bind("C-x C-s", "save-buffer");
    global.bind("C-x C-f", "find-file");
    global.bind("C-x k", "kill-buffer");
    global.bind("C-x b", "switch-to-buffer");
    global.bind("C-x M-:", "repeat-complex-command");
    global.bind("C-x RET f", "set-file-coding");
    global.bind("C-x <left>", "previous-buffer");
    global.bind("C-x 4 f", "find-file-other-window");
    expect(
      bindingsAfter([mode, global], ["C-x"]).map((binding) => [
        binding.key,
        formatTarget(binding.target),
      ]),
    ).toEqual([
      ["C-f", "find-file"],
      ["C-s", "mode-save"],
      ["M-:", "repeat-complex-command"],
      ["<left>", "previous-buffer"],
      ["RET", "prefix"],
      ["4", "prefix"],
      ["b", "mode-switch"],
      ["k", "kill-buffer"],
    ]);
  });

  it("gives each binding its full sequence", () => {
    const global = new Keymap("global");
    global.bind("C-x 4 f", "find-file-other-window");
    expect(bindingsAfter([global], ["C-x", "4"])).toEqual([
      {
        key: "f",
        keys: ["C-x", "4", "f"],
        target: { kind: "command", command: "find-file-other-window" },
      },
    ]);
  });

  it("lists the top level with an empty prefix", () => {
    const global = new Keymap("global");
    global.bind("a", "self-insert");
    global.bind("C-x C-f", "find-file");
    global.bind("M-x", "execute-extended-command");
    expect(bindingsAfter([global], []).map((binding) => binding.key)).toEqual(["C-x", "M-x", "a"]);
  });

  it("includes the bindings of a parent", () => {
    const parent = new Keymap("parent");
    parent.bind("C-x C-f", "find-file");
    const child = new Keymap("child", parent);
    child.bind("C-x k", "kill-buffer");
    expect(bindingsAfter([child], ["C-x"]).map((binding) => binding.key)).toEqual(["C-f", "k"]);
  });

  it("is empty after a command or an unbound key", () => {
    const global = new Keymap("global");
    global.bind("C-g", "keyboard-quit");
    expect(bindingsAfter([global], ["C-g"])).toEqual([]);
    expect(bindingsAfter([global], ["C-v"])).toEqual([]);
  });
});

describe("whereIs", () => {
  it("lists every sequence reaching a command, shortest first", () => {
    const global = new Keymap("global");
    global.bind("C-x C-s", "save-buffer");
    global.bind("<f2>", "save-buffer");
    global.bind("C-c s s", "save-buffer");
    expect(whereIs([global], "save-buffer")).toEqual([["<f2>"], ["C-x", "C-s"], ["C-c", "s", "s"]]);
  });

  it("leaves out a sequence an earlier map shadows", () => {
    const mode = new Keymap("mode");
    mode.bind("C-x C-s", "mode-save");
    mode.bind("C-c", "mode-command");
    const global = new Keymap("global");
    global.bind("C-x C-s", "save-buffer");
    global.bind("C-c s", "save-buffer");
    global.bind("s-s", "save-buffer");
    expect(whereIs([mode, global], "save-buffer")).toEqual([["s-s"]]);
  });

  it("finds bindings through a parent", () => {
    const parent = new Keymap("parent");
    parent.bind("C-x C-s", "save-buffer");
    expect(whereIs([new Keymap("child", parent)], "save-buffer")).toEqual([["C-x", "C-s"]]);
  });

  it("is empty for a command bound nowhere", () => {
    expect(whereIs([new Keymap("global")], "save-buffer")).toEqual([]);
  });
});

function formatTarget(target: { kind: "command"; command: string } | { kind: "prefix" }): string {
  return target.kind === "command" ? target.command : "prefix";
}

describe("Keymap.bindKeymap", () => {
  it("refuses a keymap that leads back to itself", () => {
    const parent = new Keymap("parent-map");
    const keymap = new Keymap("own-map", parent);
    const inside = new Keymap("inside-map");
    keymap.bindKeymap("C-c", inside);
    expect(() => keymap.bindKeymap("j", keymap)).toThrow("own-map would lead back to itself");
    expect(() => inside.bindKeymap("j", keymap)).toThrow("own-map would lead back to itself");
    expect(() => parent.bindKeymap("j", keymap)).toThrow("own-map would lead back to itself");
    expect(summary(keymap.lookup(["j"]))).toBe("unbound");
  });

  it("keeps the command on the way to a refused keymap", () => {
    const keymap = new Keymap("own-map");
    keymap.bind("C-f", "find-file");
    expect(() => keymap.bindKeymap("C-f C-x", keymap)).toThrow("own-map would lead back to itself");
    expect(summary(keymap.lookup(["C-f"]))).toBe("find-file");
  });

  it("takes one keymap under two keys", () => {
    const shared = new Keymap("shared-map");
    shared.bind("a", "find-file");
    const global = new Keymap("global");
    global.bindKeymap("C-x", shared);
    global.bindKeymap("C-c", shared);
    expect(commandOf(global.lookup(["C-c", "a"]))).toBe("find-file");
  });

  function globalWithControlX() {
    const controlX = new Keymap("ctl-x-map");
    controlX.bind("C-f", "find-file");
    const global = new Keymap("global-map");
    global.bindKeymap("C-x", controlX);
    return { global, controlX };
  }

  it("makes an existing keymap the prefix of a key", () => {
    const { global } = globalWithControlX();
    expect(commandOf(global.lookup(["C-x", "C-f"]))).toBe("find-file");
  });

  it("sees what is bound in that keymap later", () => {
    const { global, controlX } = globalWithControlX();
    controlX.bind("k", "kill-buffer");
    expect(commandOf(global.lookup(["C-x", "k"]))).toBe("kill-buffer");
  });

  it("binds through the prefix into that keymap", () => {
    const { global, controlX } = globalWithControlX();
    global.bind("C-x b", "switch-to-buffer");
    expect(commandOf(controlX.lookup(["b"]))).toBe("switch-to-buffer");
  });

  it("keeps the prefix when unbinding empties the keymap", () => {
    const { global, controlX } = globalWithControlX();
    global.unbind("C-x C-f");
    controlX.bind("k", "kill-buffer");
    expect(commandOf(global.lookup(["C-x", "k"]))).toBe("kill-buffer");
  });
});
