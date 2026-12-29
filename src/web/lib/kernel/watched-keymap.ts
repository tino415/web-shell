import { Keymap } from "./keymap";
import type { KeySequence } from "./keys";

export class WatchedKeymap extends Keymap {
  constructor(
    name: string,
    parent: Keymap | undefined,
    private readonly changed: () => void,
  ) {
    super(name, parent);
  }

  override bind(keys: KeySequence | string, command: string): void {
    super.bind(keys, command);
    this.changed();
  }

  override bindKeymap(keys: KeySequence | string, keymap: Keymap): void {
    super.bindKeymap(keys, keymap);
    this.changed();
  }

  override unbind(keys: KeySequence | string): void {
    super.unbind(keys);
    this.changed();
  }
}
