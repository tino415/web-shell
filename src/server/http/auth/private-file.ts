import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { randomToken } from "./secrets";

export async function readPrivateJson(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

export async function writePrivateJson(path: string, value: unknown): Promise<void> {
  const temporaryPath = `${path}.${randomToken(6)}.tmp`;
  await writeFile(temporaryPath, JSON.stringify(value, null, 2) + "\n", {
    mode: 0o600,
    flag: "wx",
  });
  await rename(temporaryPath, path);
}

export async function removePrivateFile(path: string): Promise<void> {
  await rm(path, { force: true });
}

export class SerialQueue {
  private tail: Promise<unknown> = Promise.resolve();

  run<T>(task: () => Promise<T>): Promise<T> {
    const result = this.tail.then(task);
    this.tail = result.catch(() => undefined);
    return result;
  }
}
