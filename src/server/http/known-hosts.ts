import type { ListenAddress } from "../config";

const loopbackNames = ["localhost", "127.0.0.1", "[::1]"];

export class KnownHosts {
  private readonly hosts = new Set<string>();

  constructor(origin: string) {
    this.hosts.add(new URL(origin).host.toLowerCase());
  }

  listeningOn(listen: ListenAddress): void {
    for (const name of [hostInHeader(listen.host), ...loopbackNames]) {
      this.hosts.add(`${name}:${listen.port}`.toLowerCase());
    }
  }

  allows(host: string | undefined): boolean {
    return host !== undefined && this.hosts.has(host.toLowerCase());
  }
}

function hostInHeader(host: string): string {
  return host.includes(":") ? `[${host}]` : host;
}
