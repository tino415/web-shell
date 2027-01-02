import { LispError } from "../lisp/contract";
import type { KeyOutcome, KeyReader, PrefixChoice } from "./contract";
import { bindingsAfter, keysAsBound, lookupKey, type Keymap, type KeyBinding } from "./keymap";
import {
  formatKeySequence,
  keyStrokeOfCharacter,
  withModifiers,
  type KeySequence,
  type KeyStroke,
  type StickyModifiers,
} from "./keys";

export interface KeyReaderHost {
  activeKeymaps(): Keymap[];
  runCommand(name: string, keys: KeySequence): void;
  shownNameOfCommand(name: string): string;
  labelOfPrefix(binding: KeyBinding): string;
  clearEcho(): void;
  say(text: string): void;
  giveToCurrentBuffer(stroke: KeyStroke): void;
}

interface Waiter {
  takeAndTellIfDone: (stroke: KeyStroke) => boolean;
  reject: (error: unknown) => void;
}

const noModifiers: StickyModifiers = { control: false, meta: false };

export class KeyInput implements KeyReader {
  pending = $state.raw<KeySequence>([]);
  continuations = $state.raw<readonly PrefixChoice[]>([]);
  sticky = $state.raw<StickyModifiers>(noModifiers);
  private waiter: Waiter | undefined;

  constructor(private readonly host: KeyReaderHost) {}

  toggleSticky(modifier: keyof StickyModifiers): void {
    this.sticky = { ...this.sticky, [modifier]: !this.sticky[modifier] };
  }

  pressFromKeyboard(stroke: KeyStroke): KeyOutcome {
    return this.press(stroke).outcome;
  }

  pressFromButton(stroke: KeyStroke): void {
    const pressed = this.press(stroke);
    if (pressed.outcome === "unhandled") this.host.giveToCurrentBuffer(pressed.stroke);
  }

  offerTypedText(text: string): boolean {
    if ([...text].length !== 1) return false;
    if (!this.isStickyArmed() && this.pending.length === 0 && !this.waiter) return false;
    this.pressFromButton(keyStrokeOfCharacter(text, this.sticky));
    return true;
  }

  readKey(): Promise<KeyStroke> {
    return this.wait((resolve) => (stroke) => {
      resolve(stroke);
      return true;
    });
  }

  readKeySequence(
    isComplete: (keys: KeySequence) => boolean,
    showProgress: (keys: KeySequence) => void,
  ): Promise<KeySequence> {
    const keys: KeyStroke[] = [];
    showProgress(keys);
    return this.wait((resolve) => (stroke) => {
      keys.push(stroke);
      if (isComplete(keys)) {
        resolve(keys);
        return true;
      }
      showProgress(keys);
      return false;
    });
  }

  cancel(): void {
    this.clearSequence();
    this.sticky = noModifiers;
    const waiter = this.waiter;
    this.waiter = undefined;
    waiter?.reject(new LispError("quit", "Quit"));
  }

  private press(typed: KeyStroke): { outcome: KeyOutcome; stroke: KeyStroke } {
    const waiter = this.waiter;
    if (waiter) {
      this.host.clearEcho();
      if (waiter.takeAndTellIfDone(typed) && this.waiter === waiter) this.waiter = undefined;
      return { outcome: "handled", stroke: typed };
    }
    const stroke = this.withStickyModifiers(typed);
    const sequence = [...this.pending, stroke];
    const keymaps = this.host.activeKeymaps();
    const found = lookupKey(keymaps, sequence);
    if (found.kind === "command") {
      this.host.clearEcho();
      this.clearSequence();
      this.host.runCommand(found.command, keysAsBound(keymaps, sequence));
    } else if (found.kind === "prefix") {
      this.host.clearEcho();
      this.pending = sequence;
      this.continuations = bindingsAfter(keymaps, sequence).map((binding) =>
        this.choiceOf(binding),
      );
    } else if (this.pending.length > 0) {
      this.host.clearEcho();
      this.clearSequence();
      this.host.say(`${formatKeySequence(sequence)} is undefined`);
    } else {
      return { outcome: "unhandled", stroke };
    }
    return { outcome: "handled", stroke };
  }

  private wait<T>(
    takerFor: (resolve: (value: T) => void) => (stroke: KeyStroke) => boolean,
  ): Promise<T> {
    if (this.waiter) return Promise.reject(new LispError("error", "Already reading a key"));
    return new Promise((resolve, reject) => {
      this.waiter = { takeAndTellIfDone: takerFor(resolve), reject };
    });
  }

  private withStickyModifiers(stroke: KeyStroke): KeyStroke {
    if (!this.isStickyArmed()) return stroke;
    const modified = withModifiers(stroke, this.sticky);
    this.sticky = noModifiers;
    return modified;
  }

  private isStickyArmed(): boolean {
    return this.sticky.control || this.sticky.meta;
  }

  private choiceOf(binding: KeyBinding): PrefixChoice {
    const isPrefix = binding.target.kind === "prefix";
    return {
      key: binding.key,
      label:
        binding.target.kind === "command"
          ? this.host.shownNameOfCommand(binding.target.command)
          : this.host.labelOfPrefix(binding),
      isPrefix,
    };
  }

  private clearSequence(): void {
    this.pending = [];
    this.continuations = [];
  }
}
