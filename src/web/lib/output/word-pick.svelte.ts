import type { PickedWord } from "./picked-word";
import { clearPickedWord } from "./picked-word-highlight";

export interface TappedWord {
  word: PickedWord;
  withMouse: boolean;
  box(): DOMRect | undefined;
}

export const doubleClickMs = 500;

export class WordPick {
  current = $state.raw<PickedWord | undefined>(undefined);
  #finishWaiting: (() => void) | undefined;
  #waitingTimer: ReturnType<typeof setTimeout> | undefined;

  pick({ word, withMouse }: TappedWord, onPicked: () => void): void {
    this.#stopWaiting();
    const finish = () => {
      this.#stopWaiting();
      this.current = word;
      onPicked();
    };
    if (!withMouse) return finish();
    this.#finishWaiting = finish;
    this.#waitingTimer = setTimeout(finish, doubleClickMs);
  }

  finishWaiting(): void {
    this.#finishWaiting?.();
  }

  isSettledOn(word: PickedWord | undefined): boolean {
    return this.current === word && this.#finishWaiting === undefined;
  }

  close(): void {
    this.#stopWaiting();
    this.current = undefined;
    clearPickedWord();
  }

  #stopWaiting(): void {
    clearTimeout(this.#waitingTimer);
    this.#finishWaiting = undefined;
  }
}
