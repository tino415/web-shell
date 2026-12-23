import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Candidate, CompletionResult } from "../../shared/completion";
import type { AgentTarget } from "../target/agentTarget";
import { createLocalTarget } from "../target/local";
import { TemporaryDirectories, freshSession, runBlock } from "../target/testing";
import { createCompleter, type CompleterOptions } from "./engine";
import { historyRanking } from "./historyRanking";
import type { UsageRanking } from "./ranking";

const directories = new TemporaryDirectories();
let target: AgentTarget;
let filesSession: string;
let repositorySession: string;
let files: string;
let bin: string;

const fakeCobraProgram = `#!/bin/bash
[[ $1 == __complete ]] || exit 0
shift
case "$*" in
  "help ") printf 'serve\\nstatus\\nhang\\nbroken\\n:4\\n' ;;
  "help "*) printf ':4\\n' ;;
  "serve --config="*) printf 'yaml\\nyml\\n:8\\n' ;;
  "serve --root "*) printf ':16\\n' ;;
  "serve --name "*) printf 'web one\\tFirst web\\nweb-two\\n:6\\n' ;;
  "serve -"*) printf -- '--port\\tPort to listen on\\n--config=\\tConfiguration file\\n:4\\n' ;;
  "serve "*) printf ':0\\n' ;;
  "status "*) printf 'x\\n:1\\n' ;;
  "hang "*) sleep 30 ;;
  "broken "*) echo garbage ;;
  *) printf 'serve\\tStart the server\\nstatus\\tShow the status\\nhang\\tNever answer\\nbroken\\tAnswer garbage\\n:4\\n' ;;
esac
`;

const userCompletions = {
  fakecobra:
    "__start_fakecobra() { COMPREPLY=(from-bash-completion); }; complete -o default -F __start_fakecobra fakecobra",
  slowcmd: "_slow() { sleep 47.25; }; complete -F _slow slowcmd",
};

beforeAll(async () => {
  files = directories.make();
  execFileSync("bash", [
    "-c",
    `cd "$1" && mkdir sub 'sp ace' && touch -- file.txt subway.txt -dash.txt "it's.txt" 'my file.txt' .hidden out.txt app.yaml app.json`,
    "_",
    files,
  ]);
  const repository = directories.make();
  execFileSync("bash", [
    "-c",
    `cd "$1" && git init -q -b main && git -c user.email=t@example.com -c user.name=t commit -q --allow-empty -m first && git branch maint && git branch other`,
    "_",
    repository,
  ]);
  const completionHome = directories.make();
  mkdirSync(join(completionHome, "completions"));
  for (const [command, script] of Object.entries(userCompletions)) {
    writeFileSync(join(completionHome, "completions", command), `${script}\n`);
  }
  bin = directories.make();
  writeFileSync(join(bin, "fakecobra"), fakeCobraProgram);
  chmodSync(join(bin, "fakecobra"), 0o755);

  target = createLocalTarget();
  await target.connect();
  const setUp = `export BASH_COMPLETION_USER_DIR=${completionHome} PATH=${bin}:$PATH`;
  filesSession = await freshSession(target);
  await runBlock(target, filesSession, `cd ${files}; ${setUp}`);
  repositorySession = await freshSession(target);
  await runBlock(target, repositorySession, `cd ${repository}; ${setUp}`);
});

afterAll(async () => {
  await target.disconnect();
  directories.removeAll();
});

function complete(
  line: string,
  session = filesSession,
  options: CompleterOptions = {},
): Promise<CompletionResult> {
  return createCompleter(options).complete(target, session, { line, cursor: line.length });
}

function byInsertText(result: CompletionResult): Record<string, Candidate> {
  return Object.fromEntries(
    result.candidates.map((candidate) => [candidate.insertText, candidate]),
  );
}

function inserted(result: CompletionResult): string[] {
  return result.candidates.map(({ insertText }) => insertText);
}

function rankingOf(...lines: string[]): UsageRanking {
  const entries = lines.map((line) => ({
    line,
    cwd: "/",
    targetId: target.summary().id,
    ranAt: 0,
    exitCode: 0,
  }));
  return historyRanking({ newest: async () => entries, onAppend: () => () => {} });
}

describe("commands", () => {
  it("finds git for gi", async () => {
    const result = await complete("gi");
    expect(result).toMatchObject({ replaceStart: 0, replaceEnd: 2 });
    expect(inserted(result)[0]).toBe("git");
    expect(byInsertText(result)["git"]).toMatchObject({ kind: "command", appendSpace: true });
  });

  it("completes the command of a second pipeline stage", async () => {
    const result = await complete("ls | gr");
    expect(result).toMatchObject({ replaceStart: 5, replaceEnd: 7 });
    expect(inserted(result)).toContain("grep");
  });
});

describe("bash-completion", () => {
  it("gives git subcommands", async () => {
    const result = await complete("git ch", repositorySession);
    expect(byInsertText(result)).toMatchObject({
      checkout: { kind: "subcommand", source: "bash-completion", appendSpace: true },
      cherry: { kind: "subcommand" },
      "cherry-pick": { kind: "subcommand" },
    });
  });

  it("puts the subcommands run before first, most run first", async () => {
    const ranking = rankingOf("git status", "git log", "git status", "git remote add o u");
    const first = inserted(await complete("git ", repositorySession, { ranking })).slice(0, 3);
    expect(first).toEqual(["status", "log", "remote"]);
    expect(inserted(await complete("git sta", repositorySession, { ranking }))[0]).toBe("status");
    expect(inserted(await complete("git remote ", repositorySession, { ranking }))[0]).toBe("add");
  });

  it("gives the branches of a repository as values", async () => {
    const result = await complete("git checkout ", repositorySession);
    expect(byInsertText(result)).toMatchObject({
      main: { kind: "value", appendSpace: true },
      maint: { kind: "value" },
      other: { kind: "value" },
    });
  });

  it("gives flags for tar -", async () => {
    const result = await complete("tar -");
    expect(result.candidates.length).toBeGreaterThan(0);
    expect(result.candidates.every(({ kind }) => kind === "flag")).toBe(true);
    expect(inserted(result)).toContain("-c");
  });

  it("gives ssh options without a space after the =", async () => {
    const result = await complete("ssh -o Str");
    expect(result).toMatchObject({ replaceStart: 7, replaceEnd: 10 });
    expect(byInsertText(result)["StrictHostKeyChecking="]).toEqual({
      insertText: "StrictHostKeyChecking=",
      label: "StrictHostKeyChecking=",
      kind: "value",
      source: "bash-completion",
      appendSpace: false,
    });
  });

  it("gives grep's flags in a second pipeline stage", async () => {
    const result = await complete("ls | grep -");
    expect(byInsertText(result)).toMatchObject({
      "--ignore-case": { kind: "flag", appendSpace: true },
      "--regexp=": { kind: "flag", appendSpace: false },
    });
  });

  it("answers within the time limit when the completion hangs", async () => {
    const started = Date.now();
    const result = await complete("slowcmd x", filesSession, { timeLimitMs: 1_500 });
    expect(Date.now() - started).toBeLessThan(2_500);
    expect(result.candidates).toEqual([]);
    expect(inserted(await complete("cat su"))).toEqual(["sub/", "subway.txt"]);
  });
});

describe("fish", () => {
  it("describes tar's flags", async () => {
    const result = await complete("tar -");
    expect(byInsertText(result)["-c"]).toMatchObject({
      source: "bash-completion",
      description: expect.stringMatching(/\S/),
    });
  });

  it("describes git's subcommands", async () => {
    const result = await complete("git sta", repositorySession);
    expect(byInsertText(result)["status"]?.description).toMatch(/status/i);
  });

  it("gives the flags of a command bash-completion has no specification for", async () => {
    const result = await complete("stat -");
    expect(byInsertText(result)["-L"]).toMatchObject({ kind: "flag", source: "fish" });
    expect(byInsertText(result)["-L"]?.description).toMatch(/\S/);
  });

  it("leaves an empty home empty", async () => {
    const home = directories.make();
    const session = await freshSession(target);
    await runBlock(
      target,
      session,
      `cd ${files}; export HOME=${home}; unset XDG_CONFIG_HOME XDG_DATA_HOME`,
    );

    expect(byInsertText(await complete("stat -", session))["-L"]).toMatchObject({ source: "fish" });
    expect(readdirSync(home)).toEqual([]);
  });

  it("leaves nothing behind in the home or the temporary folder, and reads the user's own completions", async () => {
    const home = directories.make();
    const temporary = directories.make();
    mkdirSync(join(home, ".config/fish/completions"), { recursive: true });
    writeFileSync(
      join(home, ".config/fish/completions/stat.fish"),
      "complete -c stat -l from-the-user -d 'Written by the user'\n",
    );
    const session = await freshSession(target);
    await runBlock(
      target,
      session,
      `cd ${files}; export HOME=${home} TMPDIR=${temporary}; unset XDG_CONFIG_HOME XDG_DATA_HOME`,
    );

    const result = await complete("stat --from", session);

    expect(byInsertText(result)["--from-the-user"]).toMatchObject({
      source: "fish",
      description: "Written by the user",
    });
    expect(readdirSync(home, { recursive: true }).sort()).toEqual([
      ".config",
      join(".config", "fish"),
      join(".config", "fish", "completions"),
      join(".config", "fish", "completions", "stat.fish"),
    ]);
    expect(readdirSync(temporary)).toEqual([]);
  });
});

describe("--help", () => {
  it("gives the flags of a system command nothing else completes, with their text", async () => {
    const result = await complete("shuf -");
    expect(byInsertText(result)["--head-count="]).toMatchObject({
      kind: "flag",
      source: "help",
      appendSpace: false,
      description: expect.stringMatching(/\S/),
    });
    expect(byInsertText(result)["-e"]).toMatchObject({ kind: "flag", source: "help" });
  });

  it("describes the flags bash-completion found and nothing else described", async () => {
    const result = await complete("tac --");
    expect(byInsertText(result)["--separator="]).toMatchObject({
      source: "bash-completion",
      description: expect.stringMatching(/\S/),
    });
  });

  it("never runs a script of the session's directory or of a directory outside the system", async () => {
    const marker = join(files, "ran");
    const script = `#!/bin/sh\necho "$0" >> ${marker}\necho "  -x, --extra   extra"\n`;
    for (const path of [join(files, "projtool"), join(bin, "bintool")]) {
      writeFileSync(path, script);
      chmodSync(path, 0o755);
    }
    for (const line of ["./projtool -", "bintool -", "./projtool ", "bintool "]) {
      expect(inserted(await complete(line))).not.toContain("--extra");
    }
    expect(existsSync(marker)).toBe(false);
  });

  it("never runs an alias of the session", async () => {
    const session = await freshSession(target);
    await runBlock(target, session, `cd ${files}; alias fold='fold -w 20'`);
    const result = await complete("fold -", session);
    expect(result.candidates.filter(({ source }) => source === "help")).toEqual([]);
  });
});

describe("files", () => {
  it("lists files and directories with their kinds and quoting", async () => {
    const result = await complete("ls ");
    expect(result.candidates).toEqual(
      expect.arrayContaining([
        {
          insertText: "'sp ace/'",
          label: "sp ace/",
          kind: "directory",
          source: "bash-completion",
          appendSpace: false,
        },
        {
          insertText: "sub/",
          label: "sub/",
          kind: "directory",
          source: "bash-completion",
          appendSpace: false,
        },
        {
          insertText: "./-dash.txt",
          label: "-dash.txt",
          kind: "file",
          source: "bash-completion",
          appendSpace: true,
        },
        {
          insertText: "'it'\\''s.txt'",
          label: "it's.txt",
          kind: "file",
          source: "bash-completion",
          appendSpace: true,
        },
        {
          insertText: "'my file.txt'",
          label: "my file.txt",
          kind: "file",
          source: "bash-completion",
          appendSpace: true,
        },
      ]),
    );
    expect(result.candidates.map(({ label }) => label)).not.toContain(".hidden");
  });

  it("gives files and directories for the start of a name", async () => {
    const result = await complete("cat su");
    expect(result).toMatchObject({ replaceStart: 4, replaceEnd: 6 });
    expect(result.candidates.map(({ insertText, kind }) => [insertText, kind])).toEqual([
      ["sub/", "directory"],
      ["subway.txt", "file"],
    ]);
  });

  it("shows hidden names once a dot is typed", async () => {
    expect(inserted(await complete("cat .h"))).toEqual([".hidden"]);
  });

  it("completes a word inside an open quote, replacing the quote too", async () => {
    const result = await complete('cat "my f');
    expect(result).toMatchObject({ replaceStart: 4, replaceEnd: 9 });
    expect(result.candidates).toEqual([
      {
        insertText: "'my file.txt'",
        label: "my file.txt",
        kind: "file",
        source: "bash-completion",
        appendSpace: true,
      },
    ]);
    expect(inserted(await complete("cat 'it"))).toEqual(["'it'\\''s.txt'"]);
    expect(inserted(await complete("cat sp\\ a"))).toEqual(["'sp ace/'"]);
  });

  it("completes a redirect target", async () => {
    const result = await complete("> ou");
    expect(result.candidates).toEqual([
      { insertText: "out.txt", label: "out.txt", kind: "file", source: "files", appendSpace: true },
    ]);
  });

  it("completes the value of an assignment prefix", async () => {
    const result = await complete("FOO=./su");
    expect(result).toMatchObject({ replaceStart: 4, replaceEnd: 8 });
    expect(inserted(result)).toEqual(["./sub/", "./subway.txt"]);
  });

  it("follows the session into another directory", async () => {
    const completer = createCompleter();
    const session = await freshSession(target);
    await runBlock(target, session, `cd ${files}`);
    const ask = () => completer.complete(target, session, { line: "ls ", cursor: 3 });
    expect(inserted(await ask())).toContain("file.txt");
    await runBlock(target, session, "cd sub && touch inside.txt");
    expect(inserted(await ask())).toEqual(["inside.txt"]);
  });

  it("caps the answer at 500 candidates", async () => {
    const many = directories.make();
    execFileSync("bash", ["-c", 'cd "$1" && touch f{000..649}', "_", many]);
    const session = await freshSession(target);
    await runBlock(target, session, `cd ${many}`);
    const result = await complete("ls ", session);
    expect(result.candidates).toHaveLength(500);
    expect(result.truncated).toBe(true);
  });
});

describe("variables", () => {
  it("gives HOME for $HO", async () => {
    const result = await complete("echo $HO");
    expect(result).toMatchObject({ replaceStart: 5, replaceEnd: 8 });
    expect(byInsertText(result)["$HOME"]).toMatchObject({ label: "HOME", kind: "variable" });
  });
});

describe("a cobra program", () => {
  it("gives subcommands with their descriptions", async () => {
    const result = await complete("fakecobra s");
    expect(result.candidates).toEqual([
      {
        insertText: "serve",
        label: "serve",
        description: "Start the server",
        kind: "subcommand",
        source: "program",
        appendSpace: true,
      },
      {
        insertText: "status",
        label: "status",
        description: "Show the status",
        kind: "subcommand",
        source: "program",
        appendSpace: true,
      },
    ]);
  });

  it("gives flags with their descriptions", async () => {
    const result = await complete("fakecobra serve --");
    expect(result.candidates).toEqual([
      expect.objectContaining({
        insertText: "--port",
        description: "Port to listen on",
        kind: "flag",
        appendSpace: true,
      }),
      expect.objectContaining({ insertText: "--config=", kind: "flag", appendSpace: false }),
    ]);
  });

  it("honours no space", async () => {
    const result = await complete("fakecobra serve --name ");
    expect(result.candidates).toEqual([
      expect.objectContaining({
        insertText: "'web one'",
        description: "First web",
        kind: "value",
        appendSpace: false,
      }),
      expect.objectContaining({ insertText: "web-two", appendSpace: false }),
    ]);
  });

  it("filters files by extension, and lists only directories when asked", async () => {
    expect(inserted(await complete("fakecobra serve --config=")).sort()).toEqual([
      "'--config=sp ace/'",
      "--config=app.yaml",
      "--config=sub/",
    ]);
    expect(inserted(await complete("fakecobra serve --root ")).sort()).toEqual([
      "'sp ace/'",
      "sub/",
    ]);
  });

  it("lists files when it has nothing and files are allowed", async () => {
    expect(inserted(await complete("fakecobra serve ap")).sort()).toEqual(["app.json", "app.yaml"]);
  });

  it("falls back to bash-completion when it errors, answers garbage or hangs", async () => {
    expect(inserted(await complete("fakecobra status "))).toEqual(["from-bash-completion"]);
    expect(inserted(await complete("fakecobra broken "))).toEqual(["from-bash-completion"]);
    const started = Date.now();
    const hanging = await complete("fakecobra hang ", filesSession, { programTimeLimitMs: 1_000 });
    expect(inserted(hanging)).toEqual(["from-bash-completion"]);
    expect(Date.now() - started).toBeLessThan(3_000);
  });
});
