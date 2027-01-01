import type { FilesInEditor } from "../files/entry-change.svelte";
import { splitMachine, withMachine } from "../machine/machine-path";
import type { OpenFile, WhereNow } from "../text/file-commands";

interface FilesByName {
  nameOf(targetId: string, path: string): string | undefined;
  openFilesAt(name: string): Promise<OpenFile[]>;
  whileChangingOnDisk(names: readonly string[], change: () => Promise<WhereNow>): Promise<void>;
}

export function filesOnTargets(files: FilesByName): FilesInEditor {
  return {
    openAt: async (targetId, path) => {
      const name = files.nameOf(targetId, path);
      return name === undefined ? [] : files.openFilesAt(name);
    },
    whileChanging: async (targetId, paths, change) => {
      const names = paths.flatMap((path) => files.nameOf(targetId, path) ?? []);
      if (names.length === 0) await change();
      else await files.whileChangingOnDisk(names, async () => byName(await change()));
    },
  };
}

function byName(whereNow: WhereNow): WhereNow {
  return async (name) => {
    const { machine, path } = splitMachine(name);
    const now = await whereNow(path);
    return now === "gone" ? now : { path: withMachine({ machine, path: now.path }) };
  };
}
