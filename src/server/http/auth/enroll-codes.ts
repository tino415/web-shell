import { randomInt } from "node:crypto";
import { join } from "node:path";
import { SerialQueue, readPrivateJson, removePrivateFile, writePrivateJson } from "./private-file";
import { hashSecret, sameSecret } from "./secrets";

export const enrollCodeLifetimeMs = 10 * 60_000;
export const maxWrongEnrollTries = 5;

export interface EnrollGrant {
  codeHash: string;
}

interface StoredEnrollCode {
  hash: string;
  expiresAt: number;
  wrongTries: number;
}

export function enrollCodePath(home: string): string {
  return join(home, "enroll-code.json");
}

export async function issueEnrollCode(home: string, now = Date.now()): Promise<string> {
  const code = randomCode();
  const stored: StoredEnrollCode = {
    hash: hashSecret(normalizeCode(code)),
    expiresAt: now + enrollCodeLifetimeMs,
    wrongTries: 0,
  };
  await writePrivateJson(enrollCodePath(home), stored);
  return code;
}

export class EnrollCodes {
  private readonly queue = new SerialQueue();

  constructor(
    private readonly path: string,
    private readonly now: () => number,
  ) {}

  check(code: string): Promise<EnrollGrant | undefined> {
    return this.queue.run(async () => {
      const stored = await this.readUsableCode();
      if (!stored) return undefined;
      if (sameSecret(stored.hash, hashSecret(normalizeCode(code))))
        return { codeHash: stored.hash };
      await writePrivateJson(this.path, { ...stored, wrongTries: stored.wrongTries + 1 });
      return undefined;
    });
  }

  consume(grant: EnrollGrant): Promise<boolean> {
    return this.queue.run(async () => {
      const stored = await this.readUsableCode();
      if (!stored || !sameSecret(stored.hash, grant.codeHash)) return false;
      await removePrivateFile(this.path);
      return true;
    });
  }

  private async readUsableCode(): Promise<StoredEnrollCode | undefined> {
    const stored = await readPrivateJson(this.path);
    if (!isStoredEnrollCode(stored)) return undefined;
    if (stored.expiresAt <= this.now() || stored.wrongTries >= maxWrongEnrollTries)
      return undefined;
    return stored;
  }
}

const codeAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const codeLength = 16;

function randomCode(): string {
  const characters = Array.from(
    { length: codeLength },
    () => codeAlphabet[randomInt(codeAlphabet.length)],
  );
  return characters.join("").replace(/(.{4})(?=.)/g, "$1-");
}

function normalizeCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function isStoredEnrollCode(value: unknown): value is StoredEnrollCode {
  if (typeof value !== "object" || value === null) return false;
  const stored = value as Record<string, unknown>;
  return (
    typeof stored.hash === "string" &&
    typeof stored.expiresAt === "number" &&
    typeof stored.wrongTries === "number"
  );
}
