import { rmSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ControlSockets } from "./controlSockets";
import { TemporaryDirectories } from "./testing";

const directories = new TemporaryDirectories();
const fallbacks: string[] = [];

afterEach(() => {
  directories.removeAll();
  for (const directory of fallbacks.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe("ControlSockets", () => {
  it("keeps the sockets in a private directory under the server's home", () => {
    const home = directories.make();
    const path = new ControlSockets(home).pathFor("box", undefined);
    expect(dirname(path)).toBe(join(home, "ssh"));
    expect(statSync(dirname(path)).mode & 0o777).toBe(0o700);
  });

  it("names a socket by the alias and the config file", () => {
    const sockets = new ControlSockets(directories.make());
    const paths = [
      sockets.pathFor("box", undefined),
      sockets.pathFor("box", undefined),
      sockets.pathFor("other", undefined),
      sockets.pathFor("box", "/etc/web-shell/ssh_config"),
    ];
    expect(new Set(paths).size).toBe(3);
  });

  it("moves to a private temporary directory when the home is too long for a socket", () => {
    const home = join(directories.make(), "a-rather-long-directory-name".repeat(3));
    const path = new ControlSockets(home).pathFor("box", undefined);
    fallbacks.push(dirname(path));
    expect(path.startsWith("/tmp/web-shell-ssh-")).toBe(true);
    expect(path.length + ".XXXXXXXXXXXXXXXX".length).toBeLessThanOrEqual(100);
    expect(statSync(dirname(path)).mode & 0o777).toBe(0o700);
  });

  it("moves there too when the home has a character an ssh option cannot carry", () => {
    const home = join(directories.make(), "with space");
    const path = new ControlSockets(home).pathFor("box", undefined);
    fallbacks.push(dirname(path));
    expect(path.startsWith("/tmp/web-shell-ssh-")).toBe(true);
  });
});
