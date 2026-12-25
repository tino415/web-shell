import { mkdtemp, stat } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { loadConfig, preparePrivateHome } from "./config";

test("defaults listen on the loopback and derive the origin from the port", () => {
  expect(loadConfig({})).toEqual({
    home: join(homedir(), ".local/share/web-shell"),
    listen: { host: "127.0.0.1", port: 7482 },
    origin: "http://localhost:7482",
    relyingPartyId: "localhost",
    secureCookies: false,
  });
});

test("an https origin sets the relying party to its host and asks for secure cookies", () => {
  const config = loadConfig({
    WEB_SHELL_LISTEN: "0.0.0.0:9000",
    WEB_SHELL_ORIGIN: "https://shell.example.net",
    WEB_SHELL_HOME: "/srv/shell",
  });

  expect(config).toEqual({
    home: "/srv/shell",
    listen: { host: "0.0.0.0", port: 9000 },
    origin: "https://shell.example.net",
    relyingPartyId: "shell.example.net",
    secureCookies: true,
  });
});

test("the machine name is read from the environment and left unset by default", () => {
  expect(loadConfig({}).machineName).toBeUndefined();
  expect(loadConfig({ WEB_SHELL_MACHINE_NAME: "laptop" }).machineName).toBe("laptop");
});

test("an empty home counts as unset", () => {
  expect(loadConfig({ WEB_SHELL_HOME: "" }).home).toBe(join(homedir(), ".local/share/web-shell"));
});

test("a malformed listen address or origin is refused", () => {
  expect(() => loadConfig({ WEB_SHELL_LISTEN: "7482" })).toThrow("WEB_SHELL_LISTEN");
  expect(() => loadConfig({ WEB_SHELL_ORIGIN: "localhost:7482" })).toThrow("WEB_SHELL_ORIGIN");
  expect(() => loadConfig({ WEB_SHELL_ORIGIN: "http://localhost:7482/app" })).toThrow(
    "WEB_SHELL_ORIGIN",
  );
});

test("the home directory is created private", async () => {
  const home = join(await mkdtemp(join(tmpdir(), "web-shell-config-")), "a/b");
  await preparePrivateHome(home);

  expect((await stat(home)).mode & 0o777).toBe(0o700);
});

test("the ssh config file is read from the environment and left unset by default", () => {
  expect(loadConfig({}).sshConfigFile).toBeUndefined();
  expect(loadConfig({ WEB_SHELL_SSH_CONFIG: "/etc/web-shell/ssh_config" }).sshConfigFile).toBe(
    "/etc/web-shell/ssh_config",
  );
});
