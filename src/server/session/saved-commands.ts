import { join } from "node:path";
import type { SavedCommand } from "../../shared/protocol";
import { SerialQueue, readPrivateJson, writePrivateJson } from "../http/auth/private-file";
import { Refusal } from "./refusal";

export const savedCommandLimit = 200;

export function savedCommandsPath(home: string): string {
  return join(home, "saved-commands.json");
}

type Listener = (commands: SavedCommand[]) => void;

export class SavedCommands {
  private readonly queue = new SerialQueue();
  private readonly listeners = new Set<Listener>();

  private constructor(
    private readonly path: string,
    private readonly now: () => number,
    private commands: SavedCommand[],
  ) {}

  static async open(path: string, now: () => number): Promise<SavedCommands> {
    const stored = await readPrivateJson(path);
    const commands = Array.isArray(stored) ? stored.filter(isSavedCommand) : [];
    return new SavedCommands(path, now, commands);
  }

  list(): SavedCommand[] {
    return this.commands;
  }

  onChange(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async save(line: string): Promise<void> {
    if (line.trim() === "") throw new Refusal("An empty line cannot be saved.");
    await this.change(() => {
      const others = this.withoutLine(line);
      if (others.length >= savedCommandLimit) {
        throw new Refusal(`${savedCommandLimit} commands are saved already. Remove one first.`);
      }
      return [{ line, savedAt: this.now() }, ...others];
    });
  }

  async forget(line: string): Promise<void> {
    await this.change(() => {
      const others = this.withoutLine(line);
      return others.length === this.commands.length ? this.commands : others;
    });
  }

  private withoutLine(line: string): SavedCommand[] {
    return this.commands.filter((command) => command.line !== line);
  }

  private async change(nextList: () => SavedCommand[]): Promise<void> {
    await this.queue.run(async () => {
      const commands = nextList();
      if (commands === this.commands) return;
      await writePrivateJson(this.path, commands);
      this.commands = commands;
      for (const listener of this.listeners) listener(commands);
    });
  }
}

function isSavedCommand(value: unknown): value is SavedCommand {
  if (typeof value !== "object" || value === null) return false;
  const command = value as Record<string, unknown>;
  return typeof command.line === "string" && typeof command.savedAt === "number";
}
