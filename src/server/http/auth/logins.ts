import { join } from "node:path";
import { SerialQueue, readPrivateJson, writePrivateJson } from "./private-file";
import { hashSecret, randomToken, sameSecret } from "./secrets";

export const loginLifetimeMs = 30 * 24 * 60 * 60_000;
const expiryRefreshStepMs = 60 * 60_000;

export interface Login {
  hash: string;
  createdAt: number;
  expiresAt: number;
}

export function loginsPath(home: string): string {
  return join(home, "logins.json");
}

export class Logins {
  private readonly queue = new SerialQueue();

  private constructor(
    private readonly path: string,
    private readonly now: () => number,
    private logins: Login[],
  ) {}

  static async open(path: string, now: () => number): Promise<Logins> {
    const stored = await readPrivateJson(path);
    const logins = Array.isArray(stored) ? stored.filter(isLogin) : [];
    return new Logins(path, now, logins);
  }

  async create(): Promise<{ token: string; login: Login }> {
    const token = randomToken();
    const login = { hash: hashSecret(token), createdAt: this.now(), expiresAt: this.freshExpiry() };
    this.logins = [...this.withoutExpired(), login];
    await this.save();
    return { token, login };
  }

  async find(token: string | undefined): Promise<Login | undefined> {
    if (!token) return undefined;
    const hash = hashSecret(token);
    const login = this.logins.reduce<Login | undefined>(
      (found, candidate) => (sameSecret(candidate.hash, hash) ? candidate : found),
      undefined,
    );
    if (!login || login.expiresAt <= this.now()) return undefined;
    if (this.freshExpiry() - login.expiresAt >= expiryRefreshStepMs) {
      login.expiresAt = this.freshExpiry();
      await this.save();
    }
    return login;
  }

  isCurrent(hash: string): boolean {
    return this.logins.some((login) => login.hash === hash && login.expiresAt > this.now());
  }

  async revoke(login: Login): Promise<void> {
    this.logins = this.logins.filter((candidate) => candidate !== login);
    await this.save();
  }

  private freshExpiry(): number {
    return this.now() + loginLifetimeMs;
  }

  private withoutExpired(): Login[] {
    return this.logins.filter((login) => login.expiresAt > this.now());
  }

  private save(): Promise<void> {
    return this.queue.run(() => writePrivateJson(this.path, this.logins));
  }
}

function isLogin(value: unknown): value is Login {
  if (typeof value !== "object" || value === null) return false;
  const login = value as Record<string, unknown>;
  return (
    typeof login.hash === "string" &&
    typeof login.createdAt === "number" &&
    typeof login.expiresAt === "number"
  );
}
