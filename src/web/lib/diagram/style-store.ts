import { styleNamed, type DiagramStyle } from "./style";

const storageKey = "web-shell.diagram-style";

export interface StyleStore {
  load(): DiagramStyle;
  save(style: DiagramStyle): void;
}

export function browserStyleStore(storage: Storage = localStorage): StyleStore {
  return {
    load: () => styleNamed(storage.getItem(storageKey)),
    save: (style) => storage.setItem(storageKey, style),
  };
}
