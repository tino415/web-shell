import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AgentTarget } from "./agentTarget";
import { createLocalTarget } from "./local";
import {
  TemporaryDirectories,
  agentProcessesMentioning,
  freshSession,
  runBlock,
  waitUntil,
} from "./testing";

const directories = new TemporaryDirectories();
let target: AgentTarget;
let session: string;
let repository: string;

const userCompletions = {
  wcmd: "complete -W 'alpha beta gamma' -X 'g*' wcmd",
  dcmd: "complete -d dcmd",
  coptcmd:
    "_copt() { compopt -o nospace -o filenames; COMPREPLY=(chosen); }; complete -F _copt coptcmd",
  fcmd: "_f() { COMPREPLY=(); }; complete -o filenames -o default -F _f fcmd",
  hangcmd: "_hang() { sleep 61.5; }; complete -F _hang hangcmd",
  ccmd: `complete -C 'printf "%s\\n" one two "$COMP_LINE|$COMP_POINT"; true' ccmd`,
};

beforeAll(async () => {
  repository = directories.make();
  execFileSync("bash", [
    "-c",
    `cd "$1" && git init -q -b main && git -c user.email=t@example.com -c user.name=t commit -q --allow-empty -m first && git branch maint && git branch other && mkdir sub && touch file.txt`,
    "_",
    repository,
  ]);
  const completionHome = directories.make();
  mkdirSync(join(completionHome, "completions"));
  for (const [command, script] of Object.entries(userCompletions)) {
    writeFileSync(join(completionHome, "completions", command), `${script}\n`);
  }
  target = createLocalTarget();
  await target.connect();
  session = await freshSession(target);
  await runBlock(
    target,
    session,
    `cd ${repository}; export BASH_COMPLETION_USER_DIR=${completionHome}`,
  );
});

afterAll(async () => {
  await target.disconnect();
  directories.removeAll();
});

describe("bashComplete", () => {
  it("drives a completion function loaded on demand", async () => {
    const answer = await target.bashComplete(session, "git checkout ma", 15);
    expect(answer.completionFunction).toBe("__git_wrap__git_main");
    expect(answer.words.map((word) => word.trimEnd())).toEqual(["main", "maint"]);
    expect(answer.nospace).toBe(true);
    expect(answer.fallBackToFiles).toBe(false);
  });

  it("finds the spec of a command given by its path", async () => {
    const answer = await target.bashComplete(session, "/usr/bin/git checkout ot", 24);
    expect(answer.words.map((word) => word.trimEnd())).toEqual(["other"]);
  });

  it("completes in the session directory with the word under the cursor", async () => {
    const answer = await target.bashComplete(session, "git checkout ma other", 15);
    expect(answer.words.map((word) => word.trimEnd())).toEqual(["main", "maint"]);
    expect((await target.bashComplete(session, "cd s", 4)).words).toEqual(["sub"]);
  });

  it("lists files for an empty word and dequotes a quoted one", async () => {
    expect((await target.bashComplete(session, "ls ", 3)).words.sort()).toEqual([
      ".git",
      "file.txt",
      "sub",
    ]);
    expect((await target.bashComplete(session, "ls 'fi", 6)).words).toEqual(["file.txt"]);
  });

  it("puts back the part of the word before a wordbreak", async () => {
    const answer = await target.bashComplete(session, "ssh -o Compression=y", 20);
    expect(answer).toMatchObject({ words: ["Compression=yes"], completionFunction: "_ssh" });
  });

  it("covers tar and apt from the library", async () => {
    expect((await target.bashComplete(session, "tar --cre", 9)).words).toEqual(["--create"]);
    expect((await target.bashComplete(session, "apt-get inst", 12)).words).toContain("install");
  });

  it("runs specs without a function through compgen", async () => {
    expect(await target.bashComplete(session, "wcmd ", 5)).toEqual({
      words: ["alpha", "beta"],
      completionFunction: null,
      filenames: false,
      nospace: false,
      fallBackToFiles: false,
    });
    expect((await target.bashComplete(session, "wcmd b", 6)).words).toEqual(["beta"]);
    expect((await target.bashComplete(session, "dcmd ", 5)).words).toEqual([".git", "sub"]);
  });

  it("runs a -C command with the completion variables", async () => {
    const answer = await target.bashComplete(session, "ccmd x", 6);
    expect(answer.words).toEqual(["one", "two", "ccmd x|6"]);
  });

  it("records the options a function sets with compopt", async () => {
    expect(await target.bashComplete(session, "coptcmd ", 8)).toMatchObject({
      words: ["chosen"],
      completionFunction: "_copt",
      nospace: true,
      filenames: true,
    });
  });

  it("falls back to files when a spec with -o default produces nothing", async () => {
    expect(await target.bashComplete(session, "fcmd ", 5)).toEqual({
      words: [],
      completionFunction: "_f",
      filenames: true,
      nospace: false,
      fallBackToFiles: true,
    });
  });

  it("leaves the command word to the caller", async () => {
    expect((await target.bashComplete(session, "gi", 2)).fallBackToFiles).toBe(true);
  });

  it("gives up on a hanging completion function and stays usable", async () => {
    const started = Date.now();
    const answer = await target.bashComplete(session, "hangcmd x", 9);
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(answer).toEqual({
      words: [],
      completionFunction: null,
      filenames: false,
      nospace: false,
      fallBackToFiles: false,
    });
    await waitUntil(() => agentProcessesMentioning("sleep 61.5").length === 0);
    expect((await target.bashComplete(session, "wcmd a", 6)).words).toEqual(["alpha"]);
  });

  it("answers nothing for a word that decodes to a NUL byte and keeps the session", async () => {
    const line = "wcmd $'\\0'";
    expect(await target.bashComplete(session, line, line.length)).toEqual({
      words: [],
      completionFunction: null,
      filenames: false,
      nospace: false,
      fallBackToFiles: false,
    });
    expect((await target.bashComplete(session, "wcmd a", 6)).words).toEqual(["alpha"]);
  });
});

describe("bashComplete without a bash-completion library", () => {
  it("answers with no function and falls back to files", async () => {
    const bare = createLocalTarget();
    try {
      await bare.connect();
      const bareSession = await freshSession(bare);
      writeFileSync(join(bare.agent.hello?.runtimeDirectory ?? "", "completion-library"), "");
      expect(await bare.bashComplete(bareSession, "git checkout ma", 15)).toEqual({
        words: [],
        completionFunction: null,
        filenames: false,
        nospace: false,
        fallBackToFiles: true,
      });
    } finally {
      await bare.disconnect();
    }
  });
});
