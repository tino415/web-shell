import type { MachineClient } from "../machine/client";

export type HomeFolder = () => Promise<string>;

export function homeFolderOf(machine: MachineClient): HomeFolder {
  let asked: Promise<string> | undefined;
  return () => {
    asked ??= machine.call("/api/machine", {}).then(
      (answer) => answer.home,
      (error: unknown) => {
        asked = undefined;
        throw error;
      },
    );
    return asked;
  };
}
