import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { sshConfigHosts } from "./sshConfig";
import { TemporaryDirectories } from "./testing";

const directories = new TemporaryDirectories();

afterEach(() => directories.removeAll());

function accountWithSshFiles(files: Record<string, string>): string {
  const home = directories.make();
  for (const [name, text] of Object.entries(files)) {
    const path = join(home, ".ssh", name);
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, text);
  }
  return home;
}

describe("sshConfigHosts", () => {
  it("offers every plain alias of the Host lines, once and in order", () => {
    const home = accountWithSshFiles({
      config: [
        "# a comment naming Host commented",
        "Host build",
        "  HostName build.internal",
        "Host *",
        "  ServerAliveInterval 30",
        "Host db-* !db-old staging prod",
        'host "quoted one"',
        "Host=equals",
        "Match host build",
        "  User someone",
        "Host build",
        "",
      ].join("\n"),
    });

    expect(sshConfigHosts({ file: join(home, ".ssh/config"), home })).toEqual([
      "build",
      "staging",
      "prod",
      "quoted one",
      "equals",
    ]);
  });

  it("follows Include, relative to ~/.ssh, with globs in name order", () => {
    const home = accountWithSshFiles({
      config: "Include conf.d/*.conf ~/.ssh/extra\nHost main\n",
      "conf.d/b.conf": "Host second\n",
      "conf.d/a.conf": "Host first\nInclude nested\n",
      nested: "Host deep\n",
      extra: "Host extra\n",
    });

    expect(sshConfigHosts({ file: join(home, ".ssh/config"), home })).toEqual([
      "first",
      "deep",
      "second",
      "extra",
      "main",
    ]);
  });

  it("survives an Include loop and a missing file", () => {
    const home = accountWithSshFiles({
      config: "Include config\nInclude missing\nHost only\n",
    });

    expect(sshConfigHosts({ file: join(home, ".ssh/config"), home })).toEqual(["only"]);
    expect(sshConfigHosts({ file: join(home, "nothing-here"), home })).toEqual([]);
  });

  it("skips an alias that ssh would take for an option", () => {
    const home = accountWithSshFiles({ config: "Host -oProxyCommand=x fine\n" });

    expect(sshConfigHosts({ file: join(home, ".ssh/config"), home })).toEqual(["fine"]);
  });

  it("ends a line at a word that starts with #, as ssh does", () => {
    const home = accountWithSshFiles({
      config: [
        "Host web # the web server",
        "Host db #old",
        "Host tag#1",
        'Host "# quoted"',
        "Include extra # with a comment",
        "",
      ].join("\n"),
      extra: "Host extra\n",
    });

    expect(sshConfigHosts({ file: join(home, ".ssh/config"), home })).toEqual([
      "web",
      "db",
      "tag#1",
      "# quoted",
      "extra",
    ]);
  });
});
