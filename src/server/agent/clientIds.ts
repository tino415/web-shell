import { createHash, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// The agent keeps a client's sessions in a directory named after the client id, so the id outlives
// the server process: the next server finds the directory and clears what it no longer needs.
export class AgentClientIds {
  readonly #seedFile: string;
  #seed: string | undefined;

  constructor(home: string) {
    this.#seedFile = join(home, "agent-client-seed");
  }

  idFor(targetId: string): string {
    this.#seed ??= this.#readOrCreateSeed();
    return createHash("sha256").update(`${this.#seed}\0${targetId}`).digest("hex").slice(0, 32);
  }

  #readOrCreateSeed(): string {
    const existing = this.#readSeed();
    if (existing !== undefined) return existing;
    const seed = randomBytes(32).toString("hex");
    try {
      writeFileSync(this.#seedFile, `${seed}\n`, { mode: 0o600, flag: "wx" });
      return seed;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") return this.#readSeed() ?? seed;
      console.warn(
        `web-shell: cannot keep the agent client id in ${this.#seedFile}; sessions left on a machine by this server are cleared only after 30 days`,
      );
      return seed;
    }
  }

  #readSeed(): string | undefined {
    try {
      const seed = readFileSync(this.#seedFile, "utf8").trim();
      return /^[0-9a-f]{64}$/.test(seed) ? seed : undefined;
    } catch {
      return undefined;
    }
  }
}
