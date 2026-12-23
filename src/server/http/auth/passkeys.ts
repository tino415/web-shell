import { join } from "node:path";
import { SerialQueue, readPrivateJson, writePrivateJson } from "./private-file";
import { randomToken } from "./secrets";

export interface Passkey {
  id: string;
  publicKey: string;
  counter: number;
  transports: string[];
  createdAt: number;
}

interface PasskeyFile {
  userId: string;
  passkeys: Passkey[];
}

export function passkeysPath(home: string): string {
  return join(home, "passkeys.json");
}

export class Passkeys {
  private readonly queue = new SerialQueue();

  private constructor(
    private readonly path: string,
    private readonly file: PasskeyFile,
  ) {}

  static async open(path: string): Promise<Passkeys> {
    const stored = await readPrivateJson(path);
    if (stored === undefined) return new Passkeys(path, { userId: randomToken(), passkeys: [] });
    if (!isPasskeyFile(stored)) throw new Error(`${path} is not a passkey file`);
    return new Passkeys(path, stored);
  }

  get userId(): string {
    return this.file.userId;
  }

  list(): readonly Passkey[] {
    return this.file.passkeys;
  }

  find(id: string): Passkey | undefined {
    return this.file.passkeys.find((passkey) => passkey.id === id);
  }

  async add(passkey: Passkey): Promise<void> {
    if (this.find(passkey.id)) throw new Error("this passkey is already enrolled");
    this.file.passkeys.push(passkey);
    await this.save();
  }

  async updateCounter(passkey: Passkey, counter: number): Promise<void> {
    passkey.counter = counter;
    await this.save();
  }

  private save(): Promise<void> {
    return this.queue.run(() => writePrivateJson(this.path, this.file));
  }
}

function isPasskeyFile(value: unknown): value is PasskeyFile {
  if (typeof value !== "object" || value === null) return false;
  const file = value as Record<string, unknown>;
  return typeof file.userId === "string" && Array.isArray(file.passkeys);
}
