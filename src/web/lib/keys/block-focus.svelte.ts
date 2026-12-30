import type { BlockId } from "../../../shared/protocol";
import { applyModifiers, sequenceForKey, type BarKey, type Modifiers } from "./key-sequences";

export type FullScreenReason = "alternate screen" | "asked";

export interface FullScreen {
  blockId: BlockId;
  reason: FullScreenReason;
}

export class BlockFocus {
  focused = $state<BlockId | undefined>(undefined);
  fullScreen = $state.raw<FullScreen | undefined>(undefined);
  ctrl = $state(false);
  alt = $state(false);
  private readonly onAlternateScreen = new Set<BlockId>();

  focus(blockId: BlockId): void {
    this.focused = blockId;
    if (this.onAlternateScreen.has(blockId) && this.fullScreen?.blockId !== blockId) {
      this.fullScreen = { blockId, reason: "alternate screen" };
    }
  }

  release(): void {
    this.focused = undefined;
    this.fullScreen = undefined;
    this.ctrl = false;
    this.alt = false;
  }

  alternateScreen(blockId: BlockId, active: boolean): void {
    if (active) {
      this.onAlternateScreen.add(blockId);
      this.focused = blockId;
      this.fullScreen = { blockId, reason: "alternate screen" };
    } else {
      this.onAlternateScreen.delete(blockId);
      if (this.fullScreen?.blockId === blockId && this.fullScreen.reason === "alternate screen") {
        this.fullScreen = undefined;
      }
    }
  }

  toggleFullScreen(blockId: BlockId): void {
    if (this.fullScreen?.blockId === blockId) {
      this.fullScreen = undefined;
      return;
    }
    this.focused = blockId;
    this.fullScreen = { blockId, reason: "asked" };
  }

  blockEnded(blockId: BlockId): void {
    this.onAlternateScreen.delete(blockId);
    if (this.focused === blockId) this.release();
    else if (this.fullScreen?.blockId === blockId) this.fullScreen = undefined;
  }

  isFullScreen(blockId: BlockId): boolean {
    return this.fullScreen?.blockId === blockId;
  }

  toggleModifier(modifier: keyof Modifiers): void {
    this[modifier] = !this[modifier];
  }

  typed(data: string, held = ""): string {
    const letters = data.slice(held.length);
    if (letters === "" || isTerminalAnswer(data)) return data;
    return data.slice(0, held.length) + applyModifiers(letters, this.takeModifiers());
  }

  chordIn(unsent: string, held: string): string | undefined {
    if (unsent.length <= held.length || !(this.ctrl || this.alt)) return undefined;
    return this.typed(unsent, held);
  }

  key(key: BarKey, applicationCursor: boolean): string {
    return sequenceForKey(key, this.takeModifiers(), applicationCursor);
  }

  private takeModifiers(): Modifiers {
    const modifiers = { ctrl: this.ctrl, alt: this.alt };
    this.ctrl = false;
    this.alt = false;
    return modifiers;
  }
}

function isTerminalAnswer(data: string): boolean {
  return data.length > 1 && data.startsWith("\x1b");
}
