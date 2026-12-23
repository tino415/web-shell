import { describe, expect, it } from "vitest";
import { noBashMessage } from "./sshBootstrap";
import { describeSshFailure } from "./sshFailure";

const context = { alias: "box", firstConnectCommand: "ssh box" };

const cases: [string, string, string][] = [
  [
    "an unknown host key",
    "Host key verification failed.\n",
    "The host key of box is not known yet. To accept it, connect once from a terminal on the server's machine: ssh box",
  ],
  [
    "a changed host key",
    "@    WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED!     @\nHost key for hidden.example has changed and you have requested strict checking.\nHost key verification failed.\n",
    "The host key of box has changed. Find out why, then update known_hosts on the server's machine.",
  ],
  [
    "a refused key",
    "someone@hidden.example: Permission denied (publickey).\n",
    "box refused the login. The server never asks for a password or a passphrase: it needs a key without one, or an ssh agent.",
  ],
  [
    "a name that does not resolve",
    "ssh: Could not resolve hostname hidden.example: No address associated with hostname\n",
    "box cannot be reached.",
  ],
  [
    "a refused connection",
    "ssh: connect to host 192.0.2.7 port 22: Connection refused\n",
    "box cannot be reached.",
  ],
  [
    "a connect timeout",
    "ssh: connect to host 192.0.2.7 port 22: Connection timed out\n",
    "box cannot be reached.",
  ],
  [
    "a broken config",
    "/home/someone/.ssh/config: line 3: Bad configuration option: hostnam\n",
    "The ssh config for box has an error.",
  ],
  [
    "a machine without bash",
    `${noBashMessage}\n`,
    "box has no bash. web-shell needs bash on the machine.",
  ],
];

describe("describeSshFailure", () => {
  for (const [name, stderr, expected] of cases) {
    it(`explains ${name} by the alias alone`, () => {
      const description = describeSshFailure(context, stderr);
      expect(description).toBe(expected);
      expect(description).not.toMatch(/hidden\.example|192\.0\.2\.7|someone/);
    });
  }

  it("leaves an unknown failure to the caller", () => {
    expect(describeSshFailure(context, "something new\n")).toBeUndefined();
  });
});
