import { join } from "node:path";
import { generateVAPIDKeys } from "web-push";
import { writePrivateJson } from "../http/auth/private-file";
import { readUndamagedJson } from "./stored-json";

export interface SigningKey {
  publicKey: string;
  privateKey: string;
}

export function signingKeyPath(home: string): string {
  return join(home, "push-key.json");
}

export class SigningKeyFile {
  private reading: Promise<SigningKey> | undefined;

  constructor(private readonly path: string) {}

  key(): Promise<SigningKey> {
    this.reading ??= this.readOrMake().catch((error: unknown) => {
      this.reading = undefined;
      throw error;
    });
    return this.reading;
  }

  private async readOrMake(): Promise<SigningKey> {
    const stored = await readUndamagedJson(this.path);
    if (isSigningKey(stored)) return stored;
    const made = generateVAPIDKeys();
    await writePrivateJson(this.path, made);
    return made;
  }
}

function isSigningKey(value: unknown): value is SigningKey {
  if (typeof value !== "object" || value === null) return false;
  const key = value as Record<string, unknown>;
  return typeof key.publicKey === "string" && typeof key.privateKey === "string";
}
