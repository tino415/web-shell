import { describe, expect, test, vi } from "vitest";
import type { CompletionResult } from "../../shared/completion";
import { applyCandidate } from "../../shared/shell";
import type { CaptureOptions, CapturedRun } from "../target/target";
import { createCompleter } from "./engine";
import { FakeCompletionTarget, entries, noBashAnswer } from "./fakeTarget";
import type { HelpSource } from "./helpPages";
import type { HelpPage } from "./helpText";
import type { UsageRanking } from "./ranking";

const session = "session";

const noHelp: HelpSource = { pageFor: async () => null };

function completeAt(target: FakeCompletionTarget, line: string, options = {}) {
  return createCompleter({ help: noHelp, ...options }).complete(target, session, {
    line,
    cursor: line.length,
  });
}

function inserted(result: CompletionResult): string[] {
  return result.candidates.map(({ insertText }) => insertText);
}

const unranked: UsageRanking = {
  timesRun: async () => new Map(),
  timesFollowed: async () => new Map(),
};

describe("command position", () => {
  test("names that start with the word, then names containing it", async () => {
    const target = new FakeCompletionTarget();
    target.commandNames = ["agit", "git", "gitk", "ls"];
    const result = await completeAt(target, "ls | gi");
    expect(result).toMatchObject({ replaceStart: 5, replaceEnd: 7, truncated: false });
    expect(result.candidates).toEqual([
      {
        insertText: "git",
        label: "git",
        kind: "command",
        source: "commands",
        appendSpace: true,
        usual: true,
      },
      { insertText: "gitk", label: "gitk", kind: "command", source: "commands", appendSpace: true },
      { insertText: "agit", label: "agit", kind: "command", source: "commands", appendSpace: true },
    ]);
  });

  test("a supplied ranking orders the names", async () => {
    const target = new FakeCompletionTarget();
    target.commandNames = ["cat", "make", "zip"];
    const ranking = { ...unranked, timesRun: async () => new Map([["zip", 4]]) };
    expect(inserted(await completeAt(target, "", { ranking }))).toEqual(["zip", "cat", "make"]);
  });

  test("a failing ranking falls back to alphabetical order", async () => {
    const target = new FakeCompletionTarget();
    target.commandNames = ["make", "cat"];
    const ranking = { ...unranked, timesRun: () => Promise.reject(new Error("unreadable")) };
    expect(inserted(await completeAt(target, "", { ranking }))).toEqual(["cat", "make"]);
  });

  test("a word with a slash completes a path", async () => {
    const target = new FakeCompletionTarget();
    target.directories["./"] = entries("build.sh bin/ .hidden");
    expect(inserted(await completeAt(target, "./b"))).toEqual(["./bin/", "./build.sh"]);
  });

  test("more than 500 names are cut and marked truncated", async () => {
    const target = new FakeCompletionTarget();
    target.commandNames = Array.from({ length: 700 }, (_, index) => `cmd${index}`);
    const result = await completeAt(target, "");
    expect(result.candidates).toHaveLength(500);
    expect(result.truncated).toBe(true);
  });
});

describe("arguments from bash-completion", () => {
  test("the whole word is replaced, quotes included, by quoted values", async () => {
    const target = new FakeCompletionTarget();
    target.bashAnswer = async () => ({ ...noBashAnswer, words: ["my value", "plain"] });
    const result = await completeAt(target, 'echo x | tool "my');
    expect(target.bashLines).toEqual(["tool 'my"]);
    expect(result).toMatchObject({ replaceStart: 14, replaceEnd: 17 });
    expect(inserted(result)).toEqual(["'my value'", "plain"]);
    const edit = applyCandidate('echo x | tool "my', result, result.candidates[0]!);
    expect(edit.line).toBe("echo x | tool 'my value' ");
  });

  test("a word put back before a wordbreak stays in the replaced value", async () => {
    const target = new FakeCompletionTarget();
    target.bashAnswer = async () => ({ ...noBashAnswer, words: ["Compression=yes"] });
    const result = await completeAt(target, "ssh -o Compression=y");
    expect(result).toMatchObject({ replaceStart: 7, replaceEnd: 20 });
    expect(result.candidates).toEqual([
      {
        insertText: "Compression=yes",
        label: "Compression=yes",
        kind: "value",
        source: "bash-completion",
        appendSpace: true,
      },
    ]);
  });

  test("files from the listing get their kinds, hidden ones only for a dot", async () => {
    const target = new FakeCompletionTarget();
    target.directories[""] = entries("sub/ file.txt .hidden -dash");
    target.bashAnswer = async () => ({
      ...noBashAnswer,
      filenames: true,
      words: ["sub", "file.txt", ".hidden", "-dash"],
    });
    const result = await completeAt(target, "cat ");
    expect(result.candidates).toEqual([
      {
        insertText: "./-dash",
        label: "-dash",
        kind: "file",
        source: "bash-completion",
        appendSpace: true,
      },
      {
        insertText: "file.txt",
        label: "file.txt",
        kind: "file",
        source: "bash-completion",
        appendSpace: true,
      },
      {
        insertText: "sub/",
        label: "sub/",
        kind: "directory",
        source: "bash-completion",
        appendSpace: false,
      },
    ]);
  });

  test("a spec that falls back to files lists the directory of the word", async () => {
    const target = new FakeCompletionTarget();
    target.directories["src/"] = entries("main.ts lib/ .cache/");
    target.bashAnswer = async () => ({ ...noBashAnswer, fallBackToFiles: true });
    expect(inserted(await completeAt(target, "tool src/"))).toEqual(["src/lib/", "src/main.ts"]);
    expect(inserted(await completeAt(target, "tool src/.c"))).toEqual(["src/.cache/"]);
  });

  test("a failing bash completion falls back to files", async () => {
    const target = new FakeCompletionTarget();
    target.directories[""] = entries("a.txt");
    target.bashAnswer = () => Promise.reject(new Error("agent gone"));
    expect(inserted(await completeAt(target, "tool "))).toEqual(["a.txt"]);
  });

  test("duplicates are dropped and the source order is kept", async () => {
    const target = new FakeCompletionTarget();
    target.bashAnswer = async () => ({ ...noBashAnswer, words: ["b", "a", "b", "c"] });
    expect(inserted(await completeAt(target, "tool "))).toEqual(["b", "a", "c"]);
  });
});

describe("arguments ranked by use", () => {
  const followedBy = (counts: Record<string, number>, asked: (readonly string[])[] = []) => ({
    ...unranked,
    timesFollowed: async (targetId: string, wordsBefore: readonly string[]) => {
      asked.push([targetId, ...wordsBefore]);
      return new Map(Object.entries(counts));
    },
  });

  test("the words used after the same words come first, most used first, the rest in source order", async () => {
    const target = new FakeCompletionTarget();
    target.bashAnswer = async () => ({
      ...noBashAnswer,
      words: ["add", "log", "remote", "stash", "status"],
    });
    const asked: (readonly string[])[] = [];
    const ranking = followedBy({ status: 5, log: 2, unknown: 9 }, asked);
    expect(inserted(await completeAt(target, "git ", { ranking }))).toEqual([
      "status",
      "log",
      "add",
      "remote",
      "stash",
    ]);
    expect(asked).toEqual([["fake", "git"]]);
  });

  test("flags and quoted values rank by the word that ran, at any depth", async () => {
    const target = new FakeCompletionTarget();
    target.bashAnswer = async () => ({ ...noBashAnswer, words: ["-a", "-v", "my value"] });
    const asked: (readonly string[])[] = [];
    const ranking = followedBy({ "my value": 1, "-v": 3 }, asked);
    expect(inserted(await completeAt(target, "tool remote x ", { ranking }))).toEqual([
      "-v",
      "'my value'",
      "-a",
    ]);
    expect(asked).toEqual([["fake", "tool", "remote", "x"]]);
  });

  test("a failing ranking keeps the source order", async () => {
    const target = new FakeCompletionTarget();
    target.bashAnswer = async () => ({ ...noBashAnswer, words: ["b", "a"] });
    const ranking = { ...unranked, timesFollowed: () => Promise.reject(new Error("unreadable")) };
    expect(inserted(await completeAt(target, "tool ", { ranking }))).toEqual(["b", "a"]);
  });
});

describe("fish", () => {
  const fishAnswering =
    (stdout: string) =>
    async (options: CaptureOptions): Promise<CapturedRun> =>
      options.argv[3] === "web-shell-fish"
        ? { exitCode: 0, stdout, timedOut: false }
        : { exitCode: 127, stdout: "", timedOut: false };

  test("a machine without fish is never asked", async () => {
    const target = new FakeCompletionTarget();
    target.bashAnswer = async () => ({
      ...noBashAnswer,
      completionFunction: "_tar",
      words: ["-c"],
    });
    expect(inserted(await completeAt(target, "tar -"))).toEqual(["-c"]);
    expect(target.captures).toEqual([]);
  });

  test("fish is asked with the quoted words, in the session", async () => {
    const target = new FakeCompletionTarget();
    target.hasFish = true;
    await completeAt(target, "FOO=1 tar 'my file' $(x) -");
    const [asked] = target.captures;
    expect(asked?.argv.slice(0, 2)).toEqual(["sh", "-c"]);
    expect(asked?.argv[3]).toBe("web-shell-fish");
    expect(asked?.argv.slice(5)).toEqual(["'tar' 'my file' '$(x)' '-'"]);
    expect(asked?.sessionId).toBe(session);
  });

  test("candidates from a bash-completion specification never wait for fish", async () => {
    const target = new FakeCompletionTarget();
    target.hasFish = true;
    target.bashAnswer = async () => ({
      ...noBashAnswer,
      completionFunction: "_tar",
      words: ["-c", "-x"],
    });
    target.captureAnswer = () => new Promise(() => {});
    const started = Date.now();

    const result = await completeAt(target, "tar -", { fishTimeLimitMs: 1_000 });

    expect(inserted(result)).toEqual(["-c", "-x"]);
    expect(Date.now() - started).toBeLessThan(500);
    expect(target.captures.filter(({ argv }) => argv[3] === "web-shell-fish")).toEqual([]);
  });

  test("fish is asked only once bash-completion has answered", async () => {
    const target = new FakeCompletionTarget();
    target.hasFish = true;
    const order: string[] = [];
    target.bashAnswer = async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      order.push("bash answered");
      return { ...noBashAnswer, completionFunction: "_minimal" };
    };
    target.captureAnswer = async (options) => {
      order.push(String(options.argv[3]));
      return fishAnswering("-v\tVerbose\n")(options);
    };

    expect(inserted(await completeAt(target, "tool -"))).toEqual(["-v"]);
    expect(order).toEqual(["bash answered", "web-shell-fish"]);
  });

  test("fish gives the candidates when bash-completion has no specification", async () => {
    const target = new FakeCompletionTarget();
    target.hasFish = true;
    target.directories[""] = entries("a.txt");
    target.bashAnswer = async () => ({
      ...noBashAnswer,
      completionFunction: "_minimal",
      fallBackToFiles: true,
    });
    target.captureAnswer = fishAnswering("-v\tVerbose\nserve\tStart serving\nfile.txt\n");
    const result = await completeAt(target, "tool ");
    expect(result.candidates.map(({ label, kind, source }) => [label, kind, source])).toEqual([
      ["-v", "flag", "fish"],
      ["serve", "subcommand", "fish"],
      ["a.txt", "file", "files"],
    ]);
  });

  test("a fish that fails or hangs leaves the other layers' answer, within its time limit", async () => {
    const target = new FakeCompletionTarget();
    target.hasFish = true;
    target.bashAnswer = async () => ({
      ...noBashAnswer,
      completionFunction: "_tool",
      words: ["x"],
    });
    target.captureAnswer = async () => ({ exitCode: 1, stdout: "x\tbroken\n", timedOut: false });
    expect((await completeAt(target, "tool ")).candidates).toEqual([
      {
        insertText: "x",
        label: "x",
        kind: "subcommand",
        source: "bash-completion",
        appendSpace: true,
      },
    ]);
    target.captureAnswer = () => new Promise(() => {});
    const started = Date.now();
    const result = await completeAt(target, "tool ", { fishTimeLimitMs: 200 });
    expect(inserted(result)).toEqual(["x"]);
    expect(Date.now() - started).toBeLessThan(1_000);
  });
});

describe("arguments from a cobra program", () => {
  const cobraSpec = { ...noBashAnswer, completionFunction: "__start_tool", words: ["fallback"] };
  const answering =
    (main: string, help = ":4\n"): ((options: { argv: string[] }) => Promise<CapturedRun>) =>
    async () => ({ exitCode: 0, stdout: `${main}\n\x1e\n${help}`, timedOut: false });

  test("the program is asked with the words after it and the word under the cursor", async () => {
    const target = new FakeCompletionTarget();
    target.bashAnswer = async () => cobraSpec;
    target.captureAnswer = answering("run\tRun it\n:4\n", "run\n:4\n");
    const result = await completeAt(target, "tool --debug 'r");
    expect(target.captures[0]?.argv.slice(5)).toEqual(["web-shell-cobra", "tool", "--debug", "r"]);
    expect(target.captures[0]?.sessionId).toBe(session);
    expect(result.candidates).toEqual([
      {
        insertText: "run",
        label: "run",
        description: "Run it",
        kind: "subcommand",
        source: "program",
        appendSpace: true,
      },
    ]);
  });

  test.each([
    ["an error directive", { exitCode: 0, stdout: "x\n:1\n\n\x1e\n:4\n", timedOut: false }],
    ["a timeout", { exitCode: 124, stdout: "", timedOut: true }],
    ["a failed run", { exitCode: 2, stdout: "x\n:4\n", timedOut: false }],
    ["no directive", { exitCode: 0, stdout: "usage: tool\n", timedOut: false }],
  ])("%s falls back to the bash-completion words", async (_, run) => {
    const target = new FakeCompletionTarget();
    target.bashAnswer = async () => cobraSpec;
    target.captureAnswer = async () => run;
    expect(inserted(await completeAt(target, "tool "))).toEqual(["fallback"]);
  });

  test("an empty answer that allows files lists files", async () => {
    const target = new FakeCompletionTarget();
    target.directories[""] = entries("a.yaml b.txt dir/");
    target.bashAnswer = async () => cobraSpec;
    target.captureAnswer = answering(":0\n");
    expect(inserted(await completeAt(target, "tool "))).toEqual(["a.yaml", "b.txt", "dir/"]);
    target.captureAnswer = answering("yaml\n:8\n");
    expect(inserted(await completeAt(target, "tool --file="))).toEqual([
      "--file=a.yaml",
      "--file=dir/",
    ]);
    target.captureAnswer = answering(":16\n");
    expect(inserted(await completeAt(target, "tool "))).toEqual(["dir/"]);
  });
});

describe("variables", () => {
  const variablesTarget = () => {
    const target = new FakeCompletionTarget();
    target.captureAnswer = async () => ({
      exitCode: 0,
      stdout: "HOME\nHOSTNAME\nPATH\n",
      timedOut: false,
    });
    return target;
  };

  test("$NA becomes $NAME", async () => {
    const result = await completeAt(variablesTarget(), "echo $HO");
    expect(result).toMatchObject({ replaceStart: 5, replaceEnd: 8 });
    expect(result.candidates[0]).toEqual({
      insertText: "$HOME",
      label: "HOME",
      kind: "variable",
      source: "variables",
      appendSpace: true,
    });
    expect(inserted(result)).toEqual(["$HOME", "$HOSTNAME"]);
  });

  test("${NA becomes ${NAME}, over a closing brace already there", async () => {
    const target = variablesTarget();
    const completer = createCompleter({ help: noHelp });
    const open = await completer.complete(target, session, { line: 'echo "${PA', cursor: 10 });
    expect(open).toMatchObject({ replaceStart: 6, replaceEnd: 10 });
    expect(open.candidates[0]).toMatchObject({ insertText: "${PATH}", appendSpace: false });
    const closed = await completer.complete(target, session, { line: "echo ${PA}/x", cursor: 9 });
    expect(closed).toMatchObject({ replaceStart: 5, replaceEnd: 10 });
  });
});

describe("files", () => {
  test("a redirect target and an assignment value complete files", async () => {
    const target = new FakeCompletionTarget();
    target.directories[""] = entries("out.txt other/");
    target.directories["/us"] = [];
    target.directories["/"] = entries("usr/ etc/");
    expect(inserted(await completeAt(target, "ls > ou"))).toEqual(["out.txt"]);
    const assignment = await completeAt(target, "FOO=/us");
    expect(assignment).toMatchObject({ replaceStart: 4, replaceEnd: 7 });
    expect(inserted(assignment)).toEqual(["/usr/"]);
  });

  test("paths come sorted by name, whichever layer listed them", async () => {
    const target = new FakeCompletionTarget();
    target.directories["src/"] = entries("util.c main.c lib/ Makefile");
    target.bashAnswer = async () => ({ ...noBashAnswer, fallBackToFiles: true });
    const sorted = ["src/Makefile", "src/lib/", "src/main.c", "src/util.c"];
    expect(inserted(await completeAt(target, "tool src/"))).toEqual(sorted);
    target.bashAnswer = async () => ({
      ...noBashAnswer,
      filenames: true,
      words: ["src/util.c", "src/main.c", "src/lib", "src/Makefile"],
    });
    expect(inserted(await completeAt(target, "ls src/"))).toEqual(sorted);
  });

  test("no position gives nothing", async () => {
    expect(await completeAt(new FakeCompletionTarget(), "ls # co")).toEqual({
      replaceStart: 7,
      replaceEnd: 7,
      candidates: [],
      truncated: false,
    });
  });
});

describe("around the layers", () => {
  test("a target that throws gives an empty answer", async () => {
    const target = new FakeCompletionTarget();
    target.summary = () => {
      throw new Error("broken");
    };
    expect(await completeAt(target, "gi")).toEqual({
      replaceStart: 2,
      replaceEnd: 2,
      candidates: [],
      truncated: false,
    });
  });

  test("a hanging target gives an answer within the time limit", async () => {
    const target = new FakeCompletionTarget();
    target.bashAnswer = () => new Promise(() => {});
    target.listDirectory = () => new Promise(() => {});
    const started = Date.now();
    expect((await completeAt(target, "tool ", { timeLimitMs: 200 })).candidates).toEqual([]);
    expect(Date.now() - started).toBeLessThan(1_000);
  });

  test("identical requests in flight share one answer", async () => {
    const target = new FakeCompletionTarget();
    let release = () => {};
    target.bashAnswer = () =>
      new Promise((resolve) => (release = () => resolve({ ...noBashAnswer, words: ["x"] })));
    const completer = createCompleter({ help: noHelp, cacheLifetimeMs: 0 });
    const request = { line: "tool ", cursor: 5 };
    const first = completer.complete(target, session, request);
    const second = completer.complete(target, session, request);
    await new Promise((resolve) => setTimeout(resolve, 20));
    release();
    expect(await first).toEqual(await second);
    expect(target.bashLines).toHaveLength(1);
  });

  test("a request made after the directory changed waits for no answer of the old one", async () => {
    const target = new FakeCompletionTarget();
    let release = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    target.bashAnswer = async () => {
      const words = [target.cwd];
      await released;
      return { ...noBashAnswer, words };
    };
    const completer = createCompleter({ help: noHelp });
    const ask = () => completer.complete(target, session, { line: "tool ", cursor: 5 });
    const before = ask();
    await vi.waitFor(() => expect(target.bashLines).toHaveLength(1));
    target.cwd = "/tmp";
    const after = ask();
    await vi.waitFor(() => expect(target.bashLines).toHaveLength(2));
    release();
    expect(inserted(await before)).toEqual(["/home/owner"]);
    expect(inserted(await after)).toEqual(["/tmp"]);
  });

  test("a repeated request is answered from the cache until the directory changes", async () => {
    const target = new FakeCompletionTarget();
    target.bashAnswer = async () => ({ ...noBashAnswer, words: [target.cwd] });
    const completer = createCompleter({ help: noHelp });
    const ask = () => completer.complete(target, session, { line: "tool ", cursor: 5 });
    expect(inserted(await ask())).toEqual(["/home/owner"]);
    expect(inserted(await ask())).toEqual(["/home/owner"]);
    expect(target.bashLines).toHaveLength(1);
    target.cwd = "/tmp";
    expect(inserted(await ask())).toEqual(["/tmp"]);
    expect(target.bashLines).toHaveLength(2);
  });
});

describe("help", () => {
  const page: HelpPage = {
    flags: [
      { name: "-a", value: "none", description: "Show all" },
      { name: "--all", value: "none", description: "Show all" },
      { name: "--size", value: "attached", description: "Block size" },
      { name: "-?", value: "none" },
    ],
    subcommands: new Map([
      ["serve", "Start serving"],
      ["status", "Show the status"],
    ]),
  };
  const helpOf = (answer: HelpPage | null, asked: string[] = []): HelpSource => ({
    pageFor: async (_request, program) => {
      asked.push(program);
      return answer;
    },
  });
  const described = (result: CompletionResult) =>
    result.candidates.map(({ label, description }) => [label, description]);

  test("describes the flags and the subcommands nothing else described", async () => {
    const target = new FakeCompletionTarget();
    target.bashAnswer = async () => ({
      ...noBashAnswer,
      completionFunction: "_tool",
      words: ["--all", "--size=", "--other", "serve", "x"],
    });
    const asked: string[] = [];
    const result = await completeAt(target, "tool ", { help: helpOf(page, asked) });
    expect(asked).toEqual(["tool"]);
    expect(described(result)).toEqual([
      ["--all", "Show all"],
      ["--size=", "Block size"],
      ["--other", undefined],
      ["serve", "Start serving"],
      ["x", undefined],
    ]);
  });

  test("is not asked when every candidate is described or none needs it", async () => {
    const target = new FakeCompletionTarget();
    target.directories[""] = entries("a.txt");
    target.bashAnswer = async () => ({
      ...noBashAnswer,
      completionFunction: "_tool",
      words: ["v"],
    });
    const asked: string[] = [];
    await completeAt(target, "tool x ", { help: helpOf(page, asked) });
    expect(asked).toEqual([]);
  });

  test("gives the flags when nothing else offers any", async () => {
    const target = new FakeCompletionTarget();
    target.directories[""] = entries("a.txt");
    target.bashAnswer = async () => ({
      ...noBashAnswer,
      completionFunction: "_minimal",
      fallBackToFiles: true,
    });
    const help = helpOf(page);
    expect(await completeAt(target, "tool --", { help })).toMatchObject({
      candidates: [
        {
          insertText: "--all",
          label: "--all",
          description: "Show all",
          kind: "flag",
          source: "help",
          appendSpace: true,
        },
        {
          insertText: "--size=",
          label: "--size=",
          description: "Block size",
          kind: "flag",
          source: "help",
          appendSpace: false,
        },
      ],
    });
    expect(inserted(await completeAt(target, "tool -", { help }))).toEqual([
      "-a",
      "--all",
      "--size=",
      "'-?'",
    ]);
    expect(inserted(await completeAt(target, "tool ", { help }))).toEqual(["a.txt"]);
  });

  test("the program's help says nothing after one of its subcommands", async () => {
    const target = new FakeCompletionTarget();
    target.bashAnswer = async () => ({
      ...noBashAnswer,
      completionFunction: "_tool",
      words: ["--all"],
    });
    const result = await completeAt(target, "tool status --", { help: helpOf(page) });
    expect(described(result)).toEqual([["--all", undefined]]);
    const deeper = await completeAt(target, "tool -v x --", { help: helpOf(page) });
    expect(described(deeper)).toEqual([["--all", "Show all"]]);
  });

  test("subcommands are described only right after the program", async () => {
    const target = new FakeCompletionTarget();
    target.bashAnswer = async () => ({
      ...noBashAnswer,
      completionFunction: "_tool",
      words: ["serve"],
    });
    const result = await completeAt(target, "tool -v ", { help: helpOf(page) });
    expect(described(result)).toEqual([["serve", undefined]]);
  });

  test("a hanging help leaves the other layers' answer within the time limit", async () => {
    const target = new FakeCompletionTarget();
    target.bashAnswer = async () => ({
      ...noBashAnswer,
      completionFunction: "_tool",
      words: ["-x"],
    });
    const help: HelpSource = { pageFor: () => new Promise(() => {}) };
    const started = Date.now();
    expect(inserted(await completeAt(target, "tool -", { help, helpTimeLimitMs: 200 }))).toEqual([
      "-x",
    ]);
    expect(inserted(await completeAt(target, "tool -", { help, timeLimitMs: 300 }))).toEqual([
      "-x",
    ]);
    expect(Date.now() - started).toBeLessThan(1_500);
  });
});
