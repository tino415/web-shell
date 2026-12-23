import { describe, expect, it } from "vitest";
import { BlockFocus } from "./block-focus.svelte";

describe("BlockFocus", () => {
  it("takes the viewport when a program switches to the alternate screen", () => {
    const focus = new BlockFocus();
    focus.alternateScreen("vim", true);
    expect(focus.fullScreen).toEqual({ blockId: "vim", reason: "alternate screen" });
    expect(focus.focused).toBe("vim");
  });

  it("gives the viewport back when the program leaves the alternate screen", () => {
    const focus = new BlockFocus();
    focus.alternateScreen("less", true);
    focus.alternateScreen("less", false);
    expect(focus.fullScreen).toBeUndefined();
    expect(focus.focused).toBe("less");
  });

  it("keeps a full screen that was asked for when the alternate screen ends", () => {
    const focus = new BlockFocus();
    focus.toggleFullScreen("b");
    focus.alternateScreen("b", true);
    focus.toggleFullScreen("b");
    focus.toggleFullScreen("b");
    focus.alternateScreen("b", false);
    expect(focus.fullScreen).toEqual({ blockId: "b", reason: "asked" });
  });

  it("returns to the composer when the focused block ends", () => {
    const focus = new BlockFocus();
    focus.alternateScreen("top", true);
    focus.blockEnded("top");
    expect(focus.focused).toBeUndefined();
    expect(focus.fullScreen).toBeUndefined();
  });

  it("takes the viewport again when a block still on the alternate screen is focused", () => {
    const focus = new BlockFocus();
    focus.alternateScreen("vim", true);
    focus.release();
    focus.focus("vim");
    expect(focus.fullScreen?.blockId).toBe("vim");
  });

  it("applies the sticky modifiers to the next key only", () => {
    const focus = new BlockFocus();
    focus.toggleModifier("ctrl");
    expect(focus.typed("c")).toBe("\x03");
    expect(focus.typed("c")).toBe("c");
    focus.toggleModifier("alt");
    expect(focus.key("ArrowLeft", false)).toBe("\x1b[1;3D");
    expect(focus.alt).toBe(false);
  });
});
