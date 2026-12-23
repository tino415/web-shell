import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync } from "node:fs";
import { join } from "node:path";

const socketPathLimit = 100;
const socketNameLength = 16;
const sshTemporarySuffixLength = ".XXXXXXXXXXXXXXXX".length;
const pathSafeForSshOptions = /^[A-Za-z0-9/._-]+$/;

export class ControlSockets {
  readonly #preferredDirectory: string;
  #directory: string | null = null;

  constructor(serverHome: string) {
    this.#preferredDirectory = join(serverHome, "ssh");
  }

  pathFor(alias: string, configFile: string | undefined): string {
    const name = createHash("sha256")
      .update(`${configFile ?? ""}\0${alias}`)
      .digest("hex")
      .slice(0, socketNameLength);
    return join(this.#privateDirectory(), name);
  }

  #privateDirectory(): string {
    this.#directory ??= fitsSocketPaths(this.#preferredDirectory)
      ? madePrivate(this.#preferredDirectory)
      : mkdtempSync("/tmp/web-shell-ssh-");
    return this.#directory;
  }
}

function fitsSocketPaths(directory: string): boolean {
  const longestSocketPath = directory.length + 1 + socketNameLength + sshTemporarySuffixLength;
  return longestSocketPath <= socketPathLimit && pathSafeForSshOptions.test(directory);
}

function madePrivate(directory: string): string {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  chmodSync(directory, 0o700);
  return directory;
}
