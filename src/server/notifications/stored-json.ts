import { basename } from "node:path";
import { readPrivateJson } from "../http/auth/private-file";

export async function readUndamagedJson(path: string): Promise<unknown> {
  try {
    return await readPrivateJson(path);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    console.warn(`web-shell: ${basename(path)} is damaged and starts anew`);
    return undefined;
  }
}
