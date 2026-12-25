import { chmod, mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

export interface ListenAddress {
  host: string;
  port: number;
}

export interface Config {
  home: string;
  listen: ListenAddress;
  origin: string;
  relyingPartyId: string;
  secureCookies: boolean;
  machineName?: string;
  sshConfigFile?: string;
}

export type Environment = Record<string, string | undefined>;

export function loadConfig(environment: Environment = process.env): Config {
  const listen = parseListenAddress(environment.WEB_SHELL_LISTEN ?? "127.0.0.1:7482");
  const origin = parseOrigin(environment.WEB_SHELL_ORIGIN ?? `http://localhost:${listen.port}`);
  return {
    home: resolve(environment.WEB_SHELL_HOME || join(homedir(), ".local/share/web-shell")),
    listen,
    origin: origin.origin,
    relyingPartyId: origin.hostname,
    secureCookies: origin.protocol === "https:",
    machineName: environment.WEB_SHELL_MACHINE_NAME || undefined,
    sshConfigFile: environment.WEB_SHELL_SSH_CONFIG
      ? resolve(environment.WEB_SHELL_SSH_CONFIG)
      : undefined,
  };
}

export async function preparePrivateHome(home: string): Promise<void> {
  await mkdir(home, { recursive: true, mode: 0o700 });
  await chmod(home, 0o700);
}

function parseListenAddress(text: string): ListenAddress {
  const separator = text.lastIndexOf(":");
  const host = text.slice(0, separator).replace(/^\[(.*)\]$/, "$1");
  const port = Number(text.slice(separator + 1));
  if (separator <= 0 || host === "" || !Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`WEB_SHELL_LISTEN must be host:port, got "${text}"`);
  }
  return { host, port };
}

function parseOrigin(text: string): URL {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new Error(`WEB_SHELL_ORIGIN must be a URL, got "${text}"`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`WEB_SHELL_ORIGIN must be http or https, got "${text}"`);
  }
  if (url.origin !== text.replace(/\/$/, "")) {
    throw new Error(`WEB_SHELL_ORIGIN must be scheme://host[:port] only, got "${text}"`);
  }
  return url;
}
