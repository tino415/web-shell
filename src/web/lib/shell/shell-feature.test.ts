import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LineRun } from "../../../shared/line-run";
import type { LinesReading } from "../../../shared/lines";
import type { MachineFacts } from "../../../shared/machine";
import { notConnected } from "../files/not-connected";
import { list } from "../lisp/values";
import { box, FakeShell, far, sessionOn } from "./fake-shell";
import type { UnsavedText } from "./saved-buffers";
import { editorDidNotLoad } from "./shell-feature";

const onTextSize = vi.fn();
const onSlideList = vi.fn();
const onNotifications = vi.fn(async (): Promise<string | undefined> => undefined);
const onOpenFolder = vi.fn();
const onManageFiles = vi.fn();
const onOpenSettings = vi.fn();
const onRunLine = vi.fn();
const onShowOutput = vi.fn(async () => undefined);
const onInsertLine = vi.fn();
const onLogOut = vi.fn(async () => undefined);
const unsavedInBrowser = vi.fn((): UnsavedText[] => []);

let fake: FakeShell;

beforeEach(async () => {
  vi.clearAllMocks();
  unsavedInBrowser.mockReturnValue([]);
  fake = await FakeShell.with([sessionOn(box, "s1")], {
    onTextSize,
    onSlideList,
    onNotifications,
    onOpenFolder,
    onManageFiles,
    onOpenSettings,
    onRunLine,
    onShowOutput,
    onInsertLine,
    onLogOut,
    unsavedInBrowser,
  });
});

afterEach(() => fake.stop());

function press(...strokes: string[]): void {
  for (const stroke of strokes) fake.editor.keys.pressFromKeyboard(stroke);
}

function factsWithHome(home: string): MachineFacts {
  return {
    hostname: "box",
    user: "me",
    home,
    osName: "Linux",
    kernel: "6",
    arch: "x86_64",
    bashVersion: "5.2",
    commandNames: [],
    completionSources: { bashCompletion: false, carapace: false, fish: false },
  };
}

describe("the shell command", () => {
  it("asks for the machine and shows the session it opened there", async () => {
    const running = fake.editor.runCommand("start-shell");
    await fake.settle();
    expect(fake.editor.minibuffer.active?.prompt).toBe("Start shell on: ");
    fake.editor.minibuffer.pick({ value: "far" });
    await fake.settle();

    const { requestId, targetId } = fake.asked("createSession");
    expect(targetId).toBe("ssh:far");
    await fake.receive({ type: "sessionCreated", requestId, session: sessionOn(far, "s2") });
    const attach = fake.asked("attachSession");
    await fake.receive({
      type: "sessionAttached",
      requestId: attach.requestId,
      session: sessionOn(far, "s2"),
      blocks: [],
    });
    await running;
    expect(fake.shown).toBe("*shell* far");
  });

  it("tells two machines of one label apart", async () => {
    fake.stop();
    const alias = { ...far, id: "ssh:box", label: "box" };
    fake = await FakeShell.with([sessionOn(box, "s1")], { targets: [box, alias] });
    void fake.editor.runCommand("start-shell");
    await fake.settle();
    const candidates = fake.editor.minibuffer.active!.candidates;
    expect(candidates.map(({ label, detail }) => [label, detail])).toEqual([
      ["box", "local · Connected"],
      ["box", "ssh:box · Connected"],
    ]);
    fake.editor.minibuffer.pick(candidates[1]!);
    await fake.settle();
    expect(fake.asked("createSession")).toMatchObject({ targetId: "ssh:box" });
  });

  it("tells a machine apart from the one whose id is its name", async () => {
    fake.stop();
    const alias = { ...far, id: "ssh:local", label: "local" };
    fake = await FakeShell.with([sessionOn(box, "s1")], { targets: [box, alias] });
    void fake.editor.runCommand("start-shell");
    await fake.settle();
    const named = fake.editor.minibuffer.active!.candidates.find(({ label }) => label === "local");
    fake.editor.minibuffer.pick(named!);
    await fake.settle();
    expect(fake.asked("createSession")).toMatchObject({ targetId: "ssh:local" });
  });

  it("leaves the user on the list opened while the machine connects", async () => {
    const running = fake.editor.runCommand("start-shell", ["ssh:far"]);
    await fake.settle();
    await fake.editor.runCommand("show-messages");
    await fake.settle();
    const { requestId } = fake.asked("createSession");
    fake.receive({ type: "sessionCreated", requestId, session: sessionOn(far, "s2") });
    await fake.settle();
    const attach = fake.asked("attachSession");
    await fake.receive({
      type: "sessionAttached",
      requestId: attach.requestId,
      session: sessionOn(far, "s2"),
      blocks: [],
    });
    await running;
    expect(fake.shown).toBe("*Messages*");
    expect(fake.editor.echo).toBe("The session on far is ready under Show buffers.");
  });

  it("says why a session did not start", async () => {
    const running = fake.editor.runCommand("start-shell", ["ssh:far"]);
    await fake.settle();
    await fake.refuse("createSession", "no route");
    await running;
    expect(fake.editor.echo).toContain("Could not start a session on far: no route");
  });

  it("starts at once with one machine", async () => {
    fake.stop();
    fake = await FakeShell.with([], { targets: [box] });
    void fake.editor.runCommand("start-shell");
    await fake.settle();
    expect(fake.editor.minibuffer.active).toBeUndefined();
    expect(fake.asked("createSession")).toMatchObject({ targetId: "local" });
  });

  it("starts one session when it is asked for twice", async () => {
    fake.stop();
    fake = await FakeShell.with([], { targets: [box] });
    void fake.editor.runCommand("start-shell");
    await fake.settle();
    const { requestId } = fake.asked("createSession");
    await fake.editor.runCommand("start-shell");
    expect(fake.asked("createSession").requestId).toBe(requestId);
    expect(fake.editor.echo).toBe("A session on box is starting already.");
  });

  it("says that a server has no machine", async () => {
    fake.stop();
    fake = await FakeShell.with([], { targets: [] });
    await fake.editor.runCommand("start-shell");
    expect(fake.editor.echo).toBe("The server has no machine to run commands on.");
  });

  it("starts by C-x t", async () => {
    press("C-x", "t");
    await fake.settle();
    expect(fake.editor.minibuffer.active?.prompt).toBe("Start shell on: ");
  });

  it("names the machine it does not know", async () => {
    await fake.editor.runCommand("start-shell", ["nowhere"]);
    expect(fake.editor.echo).toContain("No machine named nowhere");
  });
});

describe("managing files", () => {
  it("asks for what is there, or else the folder of the session on screen", async () => {
    press("C-x", "C-j");
    await fake.settle();
    expect(onManageFiles).toHaveBeenCalledExactlyOnceWith({
      show: "whatIsThere",
      targetId: "local",
      folderWhenThereIsNone: "/home/me",
    });
  });

  it("asks for the folder it is given", async () => {
    await fake.editor.runCommand("manage-files", ["/far:/etc"]);
    expect(onManageFiles).toHaveBeenCalledExactlyOnceWith({
      show: "thisFolder",
      targetId: "ssh:far",
      path: "/etc",
    });
  });
});

describe("opening a folder", () => {
  it("opens the folder of the session on screen, and follows it", async () => {
    press("C-x", "d");
    await fake.settle();
    expect(onOpenFolder).toHaveBeenCalledExactlyOnceWith({
      targetId: "local",
      path: "/home/me",
      followsSession: true,
    });
  });

  it("opens the folder of another buffer on its machine", async () => {
    const spec = { kind: "text", name: "notes", mode: "text-mode", content: "" };
    fake.editor.show(fake.editor.createBuffer({ ...spec, path: "/far:/srv/notes" }));
    await fake.editor.runCommand("open-folder");
    expect(onOpenFolder).toHaveBeenCalledExactlyOnceWith({
      targetId: "ssh:far",
      path: "/srv",
      followsSession: false,
    });
  });

  it("opens the home folder of the server's machine, which it connects, with nothing on screen", async () => {
    fake.stop();
    const off = { ...box, status: "disconnected" as const };
    fake = await FakeShell.with([], { targets: [far, off], onOpenFolder });
    void fake.editor.runCommand("open-folder");
    await fake.settle();
    const { requestId, targetId } = fake.asked("connectTarget");
    expect(targetId).toBe("local");
    await fake.receive({
      type: "targetChanged",
      target: { ...box, facts: factsWithHome("/home/me") },
    });
    await fake.receive({ type: "ok", requestId });
    expect(onOpenFolder).toHaveBeenCalledExactlyOnceWith({
      targetId: "local",
      path: "/home/me",
      followsSession: false,
    });
  });

  it.each([
    ["/etc", "local", "/etc"],
    ["/far:/etc", "ssh:far", "/etc"],
    ["src", "local", "/home/me/src"],
  ])("opens the folder %s it is given", async (path, targetId, opened) => {
    await fake.editor.runCommand("open-folder", [path]);
    expect(onOpenFolder).toHaveBeenCalledExactlyOnceWith({
      targetId,
      path: opened,
      followsSession: false,
    });
  });

  it("names the machine it does not know", async () => {
    await fake.editor.runCommand("open-folder", ["/nowhere:/etc"]);
    expect(onOpenFolder).not.toHaveBeenCalled();
    expect(fake.editor.echo).toContain("There is no machine named nowhere.");
  });
});

describe("opening a file before the file editor has loaded", () => {
  let loaded: (hasLoaded: boolean) => void;

  beforeEach(async () => {
    fake.stop();
    const fileEditorLoaded = new Promise<boolean>((resolve) => (loaded = resolve));
    fake = await FakeShell.with([], { fileEditorLoaded: () => fileEditorLoaded });
  });

  it.each(["open-file", "open-scratch", "open-init-file"])(
    "%s waits and then runs",
    async (name) => {
      const run = vi.fn();
      void fake.editor.runCommand(name);
      await fake.settle();
      fake.editor.lisp.defineFunction({ name, doc: "", parameters: [], interactive: true, run });
      expect(run).not.toHaveBeenCalled();
      loaded(true);
      await fake.settle();
      expect(run).toHaveBeenCalledOnce();
    },
  );

  it("keeps one row in Messages for the command that waited", async () => {
    const running = fake.editor.runCommand("open-scratch", undefined, "menu");
    await fake.settle();
    await fake.editor.load(`(defcommand open-scratch () (error "no room"))`, "text.lisp");
    loaded(true);
    await running;
    expect(await fake.rowsOfMessages()).toEqual([
      ["Open scratch", expect.stringMatching(/^Built in, [\d:]+\. Failed: no room$/), "menu"],
      ["no room", undefined, undefined],
      ["Show messages", expect.stringMatching(/^Built in, [\d:]+$/), "app"],
    ]);
  });

  it.each(["open-file", "open-scratch", "open-init-file"])(
    "%s says in Messages that the editor did not load",
    async (name) => {
      loaded(false);
      await fake.editor.runCommand(name);
      expect(fake.editor.echo).toBe(editorDidNotLoad);
      const [row] = await fake.rowsOfMessages();
      expect(row![1]!.replace(/\d\d:\d\d:\d\d/, "<time>")).toBe(
        `Built in, <time>. Failed: ${editorDidNotLoad}`,
      );
    },
  );

  it("open-file hands on the file it was given", async () => {
    const run = vi.fn();
    void fake.editor.runCommand("open-file", ["/etc/hosts"]);
    const parameters = [{ name: "file", kind: "file" as const }];
    fake.editor.lisp.defineFunction({
      name: "open-file",
      doc: "",
      parameters,
      interactive: true,
      run,
    });
    loaded(true);
    await fake.settle();
    expect(run).toHaveBeenCalledExactlyOnceWith("/etc/hosts");
  });

  it("says so when the editor does not load", async () => {
    press("C-x", "C-f");
    await fake.settle();
    loaded(false);
    await fake.settle();
    expect(fake.editor.echo).toBe(
      "The editor did not load, so files open to read only. Reload to try again.",
    );
  });
});

describe("the settings as commands", () => {
  it("opens the machines and the settings", async () => {
    await fake.editor.runCommand("show-machines-and-settings");
    expect(onOpenSettings).toHaveBeenCalledOnce();
  });

  it("passes on a size and a list it knows", async () => {
    await fake.editor.runCommand("set-text-size", [14]);
    await fake.editor.runCommand("set-slide-list", ["fits"]);
    await fake.editor.runCommand("log-out");
    expect(onTextSize).toHaveBeenCalledWith(14);
    expect(onSlideList).toHaveBeenCalledWith("fits");
    expect(onLogOut).toHaveBeenCalledOnce();
  });

  it("refuses a size there is not", async () => {
    await fake.editor.runCommand("set-text-size", [99]);
    expect(onTextSize).not.toHaveBeenCalled();
    expect(fake.editor.echo).toContain("No text size 99");
  });
});

describe("a line that Lisp gives the shell", () => {
  async function runOwnCommand(body: string): Promise<void> {
    await fake.editor.load(`(defcommand own () ${body})`, "init.lisp");
    await fake.editor.runCommand("own");
  }

  it("runs in the shell with its words quoted", async () => {
    await runOwnCommand(`(shell-send "tail -n" 5 "my notes")`);
    expect(onRunLine).toHaveBeenCalledExactlyOnceWith("tail -n 5 'my notes'");
    expect(onInsertLine).not.toHaveBeenCalled();
  });

  it("goes on the command line without running", async () => {
    await runOwnCommand(`(shell-insert "rm --" "a;b")`);
    expect(onInsertLine).toHaveBeenCalledExactlyOnceWith("rm -- 'a;b'");
    expect(onRunLine).not.toHaveBeenCalled();
  });

  it("carries the answer a command asked for as one word", async () => {
    const own = `(defcommand find-text ((text string "Find: ")) (shell-send "grep -rnI --" text))`;
    await fake.editor.load(own, "init.lisp");
    const running = fake.editor.runCommand("find-text");
    await fake.settle();
    expect(fake.editor.minibuffer.active?.prompt).toBe("Find: ");
    fake.editor.minibuffer.pick({ value: "$(reboot); it's" });
    await running;
    expect(onRunLine).toHaveBeenCalledExactlyOnceWith(
      String.raw`grep -rnI -- '$(reboot); it'\''s'`,
    );
  });

  it("stands in Messages under the command that sent it", async () => {
    await runOwnCommand(`(shell-send "tail -n" 5 "my notes") (shell-insert "ls")`);
    expect((await fake.rowsOfMessages()).slice(0, 3)).toEqual([
      ["Own", expect.stringMatching(/^init\.lisp, \d\d:\d\d:\d\d$/), "app"],
      ["$ tail -n 5 'my notes'", "shell-send", undefined],
      ["$ ls", "shell-insert", undefined],
    ]);
  });

  it("is not in Messages when it is refused, and its command says why", async () => {
    fake.loseTheServer();
    await runOwnCommand(`(shell-run "ls")`);
    const rows = await fake.rowsOfMessages();
    expect(rows[0]![1]).toMatch(
      /\. Failed: The server cannot be reached\. Try again once it is\.$/,
    );
    expect(rows.map(([title]) => title)).toEqual(["Own", "Show messages"]);
  });

  it("is a command that Run command offers only when it runs on its own", () => {
    const functions = fake.editor.lisp.describeFunctions();
    const names = functions.filter(({ kind }) => kind === "command").map(({ name }) => name);
    expect(names).toContain("start-shell");
    expect(names).toContain("shell-run");
    for (const name of ["shell-send", "shell-insert", "shell-lines"])
      expect(names).not.toContain(name);
  });

  it.each(["shell-run", "shell-send", "shell-insert"])(
    "%s is refused while a source loads",
    async (name) => {
      await fake.editor.load(`(${name} "ls")`, "init.lisp");
      expect(fake.editor.echo).toBe("init.lisp:1: No line runs while the init file loads.");
      expect(() => fake.asked("runLine")).toThrow();
      expect(onRunLine).not.toHaveBeenCalled();
      expect(onInsertLine).not.toHaveBeenCalled();
    },
  );

  it("is refused while the server is away", async () => {
    fake.loseTheServer();
    await runOwnCommand(`(shell-run "ls")`);
    expect(fake.editor.echo).toBe("The server cannot be reached. Try again once it is.");
    expect(onRunLine).not.toHaveBeenCalled();
  });

  it.each([
    [
      "shell-send",
      "shell-send runs its line in a shell, and no shell is in use. Start shell opens one, and Show buffers lists those that run.",
    ],
    [
      "shell-insert",
      "shell-insert puts its line on the command line of a shell, and no shell is in use. Start shell opens one, and Show buffers lists those that run.",
    ],
  ])("%s is refused with no shell in use", async (name, refusal) => {
    fake.stop();
    fake = await FakeShell.with([], { onRunLine, onInsertLine });
    await runOwnCommand(`(${name} "ls")`);
    expect(fake.editor.echo).toBe(refusal);
    expect(onRunLine).not.toHaveBeenCalled();
    expect(onInsertLine).not.toHaveBeenCalled();
  });

  it("is refused when it cannot take the words behind it", async () => {
    await runOwnCommand(`(shell-run "ls;" "a")`);
    expect(fake.editor.echo).toBe(
      "The line takes no words: it ends in an open quote, an operator or a comment.",
    );
    await runOwnCommand(`(shell-send "ls;")`);
    expect(onRunLine).toHaveBeenCalledExactlyOnceWith("ls;");
  });

  it("takes text and numbers, nothing else", async () => {
    await runOwnCommand(`(shell-run "ls" 'home)`);
    expect(fake.editor.echo).toBe("Wrong type argument: stringp, home");
    expect(onRunLine).not.toHaveBeenCalled();
  });
});

describe("a line that runs on its own", () => {
  const atHome = { ...box, facts: factsWithHome("/home/me") };
  const printed = (output: string, exitCode = 0): LineRun => ({
    ran: true,
    output,
    end: { how: "ended", exitCode },
  });

  async function start(surroundings: Parameters<typeof FakeShell.with>[1] = {}): Promise<void> {
    fake.stop();
    fake = await FakeShell.with([], {
      targets: [atHome, far],
      onRunLine,
      onShowOutput,
      ...surroundings,
    });
  }

  async function runs(source: string): Promise<{ done: Promise<void> }> {
    await fake.editor.load(`(defcommand own () ${source})`, "init.lisp");
    const done = fake.editor.runCommand("own");
    await fake.settle();
    return { done };
  }

  async function answer(run: LineRun): Promise<void> {
    const { requestId } = fake.asked("runLine");
    await fake.receive({ type: "lineRan", requestId, run });
  }

  async function echoAfter(run: LineRun): Promise<string> {
    await start();
    const { done } = await runs(`(shell-run "df -h")`);
    await answer(run);
    await done;
    return fake.editor.echo;
  }

  it("needs no shell, runs at home on the server's machine and shows what it prints", async () => {
    await start();
    const { done } = await runs(`(shell-run "df -h")`);
    expect(fake.asked("runLine")).toMatchObject({
      targetId: "local",
      path: "/home/me",
      line: "df -h",
    });
    await answer(printed("Filesystem\n"));
    await done;
    expect(onShowOutput).toHaveBeenCalledExactlyOnceWith(
      { line: "df -h", targetId: "local", path: "/home/me", text: "Filesystem\n" },
      undefined,
    );
    expect(fake.editor.echo).toBe("");
  });

  it("runs on the machine and in the folder of the shell on screen, and not in that shell", async () => {
    fake.stop();
    fake = await FakeShell.with([sessionOn(far, "s1", { cwd: "/srv" })], {
      onRunLine,
      onShowOutput,
    });
    const { done } = await runs(`(shell-run "ls --" "a b")`);
    expect(fake.asked("runLine")).toMatchObject({
      targetId: "ssh:far",
      path: "/srv",
      line: "ls -- 'a b'",
    });
    await answer(printed("x\n"));
    await done;
    expect(onShowOutput).toHaveBeenCalledExactlyOnceWith(
      { line: "ls -- 'a b'", targetId: "ssh:far", path: "/srv", text: "x\n" },
      fake.buffers.bufferOf("s1"),
    );
    expect(onRunLine).not.toHaveBeenCalled();
  });

  it("is asked for by M-!, also over a shell", async () => {
    press("M-!");
    await fake.settle();
    expect(fake.editor.minibuffer.active?.prompt).toBe("Run: ");
    fake.editor.minibuffer.pick({ value: "df -h" });
    await fake.settle();
    expect(fake.asked("runLine")).toMatchObject({ line: "df -h", path: "/home/me" });
  });

  it("stands in Messages as the line of shell-run", async () => {
    await start();
    const { done } = await runs(`(shell-run "df -h")`);
    await answer(printed("x"));
    await done;
    expect((await fake.rowsOfMessages())[1]).toEqual([
      "$ df -h",
      "shell-run, in a buffer of its own",
      undefined,
    ]);
  });

  it("is refused when it is blank", async () => {
    await start();
    const { done } = await runs(`(shell-run " ")`);
    await done;
    expect(fake.editor.echo).toBe("There is no line to run.");
    expect(() => fake.asked("runLine")).toThrow();
  });

  it.each<[string, LineRun, string]>([
    ["printed nothing", printed(""), "Nothing printed by df -h"],
    ["failed", printed("said", 2), "Status 2 from df -h"],
    ["failed in silence", printed("", 2), "Nothing printed and status 2 from df -h"],
    [
      "printed too much",
      { ran: true, output: "aaa", end: { how: "cut" } },
      "Only the first 200 kB from df -h",
    ],
    [
      "ran too long",
      { ran: true, output: "aaa", end: { how: "stoppedAtTheTimeLimit" } },
      "No end within 10 seconds for df -h. A line that runs longer belongs in a shell.",
    ],
  ])("says so when it %s", async (_how, run, sentence) => {
    expect(await echoAfter(run)).toBe(sentence);
    expect(onShowOutput).toHaveBeenCalledOnce();
  });

  it("fails its command at the time limit and not by a status", async () => {
    await echoAfter({ ran: true, output: "", end: { how: "stoppedAtTheTimeLimit" } });
    expect((await fake.rowsOfMessages())[0]![1]).toMatch(
      /\. Failed: No end within 10 seconds for df -h\. A line that runs longer belongs in a shell\.$/,
    );
    await echoAfter(printed("", 2));
    expect((await fake.rowsOfMessages())[0]![1]).not.toContain("Failed");
  });

  it("says that its machine is not connected and why no answer came", async () => {
    expect(await echoAfter({ ran: false, reason: "notConnected" })).toBe(notConnected);
    await start();
    const { done } = await runs(`(shell-run "df -h")`);
    await fake.refuse("runLine", "the agent exited");
    await done;
    expect(fake.editor.echo).toBe("No answer for df -h: the agent exited");
    expect(onShowOutput).not.toHaveBeenCalled();
  });

  it("is not sent after a Quit while its folder is resolved", async () => {
    await start({ targets: [{ ...box, status: "disconnected" }] });
    const { done } = await runs(`(shell-run "df -h")`);
    const { requestId } = fake.asked("connectTarget");
    await fake.editor.runCommand("quit");
    await done;
    await fake.receive({ type: "targetChanged", target: atHome });
    await fake.receive({ type: "ok", requestId });
    expect(fake.editor.echo).toBe("Quit");
    expect(() => fake.asked("runLine")).toThrow();
    expect((await fake.rowsOfMessages()).map(([title]) => title)).not.toContain("$ df -h");
  });

  it("is not sent after a Quit while the editor loads", async () => {
    const loading = Promise.withResolvers<boolean>();
    await start({ fileEditorLoaded: () => loading.promise });
    const { done } = await runs(`(shell-run "df -h")`);
    await fake.editor.runCommand("quit");
    await done;
    loading.resolve(true);
    await fake.settle();
    expect(fake.editor.echo).toBe("Quit");
    expect(() => fake.asked("runLine")).toThrow();
  });

  it("is not sent when the editor did not load", async () => {
    await start({ fileEditorLoaded: async () => false });
    const { done } = await runs(`(shell-run "df -h")`);
    await done;
    expect(fake.editor.echo).toBe(
      "The editor did not load, so what a line prints cannot be shown. Reload to try again.",
    );
    expect(() => fake.asked("runLine")).toThrow();
  });
});

describe("the lines a line of Lisp gets back", () => {
  async function startOwnCommand(body: string): Promise<{ done: Promise<void> }> {
    await fake.editor.load(`(defcommand own () (setq picked ${body}))`, "init.lisp");
    const done = fake.editor.runCommand("own");
    await fake.settle();
    return { done };
  }

  async function answer(reading: LinesReading): Promise<void> {
    const { requestId } = fake.asked("readLines");
    await fake.receive({ type: "linesRead", requestId, reading });
  }

  it("come from the session in use, as a list", async () => {
    const { done } = await startOwnCommand(String.raw`(shell-lines "printf '%s\\n'" "a b")`);
    expect(fake.asked("readLines")).toMatchObject({
      sessionId: "s1",
      line: String.raw`printf '%s\n' 'a b'`,
    });
    await answer({ read: true, lines: ["a b", "c"] });
    await done;
    expect(fake.editor.lisp.variable("picked")).toEqual(list("a b", "c"));
    expect(onRunLine).not.toHaveBeenCalled();
  });

  it("leave their line in Messages", async () => {
    const { done } = await startOwnCommand(`(shell-lines "git branch")`);
    await answer({ read: true, lines: ["main"] });
    await done;
    expect((await fake.rowsOfMessages())[1]).toEqual([
      "$ git branch",
      "shell-lines, not shown in the shell",
      undefined,
    ]);
  });

  it("are the names completing-read offers", async () => {
    await startOwnCommand(`(completing-read "Branch: " (shell-lines "git branch") t)`);
    expect(fake.editor.minibuffer.active).toBeUndefined();
    await answer({ read: true, lines: ["main", "next"] });
    const offered = fake.editor.minibuffer.active!.candidates.map(({ value }) => value);
    expect(offered).toEqual(["main", "next"]);
    fake.editor.minibuffer.quit();
  });

  it("are refused while the init file loads", async () => {
    await fake.editor.load(`(shell-lines "ls")`, "init.lisp");
    expect(fake.editor.echo).toBe("init.lisp:1: No line runs while the init file loads.");
    expect(() => fake.asked("readLines")).toThrow();
  });

  it("are refused with no shell in use", async () => {
    fake.stop();
    fake = await FakeShell.with([]);
    await startOwnCommand(`(shell-lines "ls")`);
    expect(fake.editor.echo).toBe(
      "shell-lines runs its line in the folder of a shell, and no shell is in use. Start shell opens one, and Show buffers lists those that run.",
    );
    expect(() => fake.asked("readLines")).toThrow();
  });

  it("stop the command when another shell is in use by then", async () => {
    fake.stop();
    fake = await FakeShell.with([sessionOn(box, "s1"), sessionOn(box, "s2")]);
    const { done } = await startOwnCommand(`(shell-lines "git branch")`);
    void fake.shell.openSession("s2");
    await answer({ read: true, lines: ["main"] });
    await done;
    expect(fake.editor.echo).toBe("The shell in use changed while git branch ran");
  });

  it("give condition-case the sentence of a line that fails", async () => {
    const { done } = await startOwnCommand(
      `(condition-case err (shell-lines "false") (error (cadr err)))`,
    );
    await answer({ read: false, reason: "failed", exitCode: 1, said: "" });
    await done;
    expect(fake.editor.lisp.variable("picked")).toBe("No message and status 1 from false");
  });

  it("are no longer waited for after Quit", async () => {
    const { done } = await startOwnCommand(`(shell-lines "sleep 8")`);
    await fake.editor.runCommand("quit");
    await done;
    expect(fake.editor.busy).toBe(false);
    expect(fake.editor.echo).toBe("Quit");
    await answer({ read: true, lines: ["late"] });
    expect(fake.editor.echo).toBe("Quit");
  });
});

describe("the notifications", () => {
  it("are turned on and off", async () => {
    await fake.editor.runCommand("set-notifications", ["on"]);
    await fake.editor.runCommand("set-notifications", ["off"]);
    expect(onNotifications.mock.calls).toEqual([["on"], ["off"]]);
    expect(fake.editor.echo).toBe("");
  });

  it("say why they stay off", async () => {
    onNotifications.mockResolvedValueOnce("This browser cannot receive notifications.");
    await fake.editor.runCommand("set-notifications", ["on"]);
    expect(fake.editor.echo).toBe("This browser cannot receive notifications.");
  });

  it("take no other choice", async () => {
    await fake.editor.runCommand("set-notifications", ["maybe"]);
    expect(onNotifications).not.toHaveBeenCalled();
    expect(fake.editor.echo).toBe("No choice for notifications maybe");
  });

  it("wait until a source has loaded", async () => {
    await fake.editor.load(`(set-notifications "on")`, "init.lisp");
    expect(fake.editor.echo).toBe(
      "init.lisp:1: Notifications wait until the init file has loaded. Quit stops it.",
    );
    expect(onNotifications).not.toHaveBeenCalled();
  });
});

describe("logging out", () => {
  it("waits until a source has loaded", async () => {
    await fake.editor.load("(log-out)", "init.lisp");
    expect(fake.editor.echo).toBe(
      "init.lisp:1: Log out waits until the init file has loaded. Quit stops it.",
    );
    expect(onLogOut).not.toHaveBeenCalled();
  });

  function unsavedBuffer(name: string) {
    const buffer = fake.editor.createBuffer({ kind: "text", name, mode: "text-mode", content: "" });
    buffer.modified = true;
  }

  it("asks before it loses the text of a buffer that is not saved", async () => {
    unsavedBuffer("notes.txt");
    const running = fake.editor.runCommand("log-out");
    await fake.settle();
    expect(fake.editor.minibuffer.active?.prompt).toBe(
      "notes.txt is not saved; log out and lose the changes? (y or n) ",
    );
    fake.editor.minibuffer.pick({ value: "n" });
    await running;
    expect(onLogOut).not.toHaveBeenCalled();
  });

  it("counts the buffers when several are not saved", async () => {
    unsavedBuffer("a");
    unsavedBuffer("b");
    void fake.editor.runCommand("log-out");
    await fake.settle();
    expect(fake.editor.minibuffer.active?.prompt).toContain("2 buffers are not saved; log out");
  });
});

describe("logging out with text only the browser holds", () => {
  it("asks about text that did not come back", async () => {
    unsavedInBrowser.mockReturnValue([{ name: "plan.txt", path: "/plan.txt" }]);
    void fake.editor.runCommand("log-out");
    await fake.settle();
    expect(fake.editor.minibuffer.active?.prompt).toContain("plan.txt is not saved; log out");
    expect(onLogOut).not.toHaveBeenCalled();
  });

  it("counts a file once, whether it is open or not", async () => {
    const spec = { kind: "text", name: "plan.txt", mode: "text-mode", content: "" };
    fake.editor.createBuffer({ ...spec, path: "/plan.txt" }).modified = true;
    unsavedInBrowser.mockReturnValue([{ name: "plan.txt", path: "/plan.txt" }]);
    void fake.editor.runCommand("log-out");
    await fake.settle();
    expect(fake.editor.minibuffer.active?.prompt).toContain("plan.txt is not saved; log out");
  });

  it("does not ask about a buffer with no file that is open and unchanged", async () => {
    fake.editor.createBuffer({ kind: "text", name: "loose", mode: "text-mode", content: "" });
    unsavedInBrowser.mockReturnValue([{ name: "loose", path: undefined }]);
    await fake.editor.runCommand("log-out");
    expect(onLogOut).toHaveBeenCalledOnce();
  });
});

describe.each([
  ["C-x k", () => press("C-x", "k")],
  ["close-buffer", () => void fake.editor.runCommand("close-buffer")],
])("%s in a session", (_, close) => {
  it("closes the session", async () => {
    await listBlocks();
    await closeWith(close);
    expect(fake.asked("closeSession")).toMatchObject({ sessionId: "s1" });
  });

  it("asks first when it is not known yet what runs in it", async () => {
    await closeWith(close);
    expect(fake.editor.minibuffer.active?.prompt).toBe(
      "*shell* box is still loading; close it anyway? (y or n) ",
    );
    expect(() => fake.asked("closeSession")).toThrow();
  });

  it("asks first when a program runs in it, and closes it on yes", async () => {
    await startProgram();
    await closeWith(close);
    expect(fake.editor.minibuffer.active?.prompt).toBe(programRunsIn("*shell* box"));
    expect(() => fake.asked("closeSession")).toThrow();
    fake.editor.minibuffer.pick({ value: "y" });
    await fake.settle();
    expect(fake.asked("closeSession")).toMatchObject({ sessionId: "s1" });
  });

  it("asks about the program after Lisp marked the buffer as modified", async () => {
    await startProgram();
    fake.editor.current!.modified = true;
    await closeWith(close);
    expect(fake.editor.minibuffer.active?.prompt).toBe(programRunsIn("*shell* box"));
  });

  it("asks about a program that started while the server was out of reach", async () => {
    await listBlocks();
    fake.loseTheServer();
    await fake.reachTheServerAgain();
    await fake.receive({ type: "busySessions", sessionIds: ["s1"] });
    await closeWith(close);
    expect(fake.editor.minibuffer.active?.prompt).toBe(programRunsIn("*shell* box"));
  });

  it("leaves the program running on no", async () => {
    await startProgram();
    await closeWith(close);
    fake.editor.minibuffer.pick({ value: "n" });
    await fake.settle();
    expect(() => fake.asked("closeSession")).toThrow();
    expect(fake.shown).toBe("*shell* box");
    expect(fake.shell.blocks.running).toHaveLength(1);
  });
});

describe("close-buffer of a shell that is not on screen", () => {
  beforeEach(async () => {
    fake.stop();
    fake = await FakeShell.with([sessionOn(box, "s1"), sessionOn(far, "s2")]);
    await startProgram();
  });

  async function killTheOther() {
    await closeWith(
      () => void fake.editor.runCommand("close-buffer", [fake.buffers.bufferOf("s2")!]),
    );
  }

  it("closes it at once when only the one on screen runs a program", async () => {
    await fake.receive({ type: "busySessions", sessionIds: ["s1"] });
    await killTheOther();
    expect(fake.editor.minibuffer.active).toBeUndefined();
    expect(fake.asked("closeSession")).toMatchObject({ sessionId: "s2" });
  });

  it("asks first when a program runs in it", async () => {
    await fake.receive({ type: "busySessions", sessionIds: ["s1", "s2"] });
    await killTheOther();
    expect(fake.editor.minibuffer.active?.prompt).toBe(programRunsIn("*shell* far"));
    expect(() => fake.asked("closeSession")).toThrow();
  });

  it("asks first when it is not known yet what runs in it", async () => {
    await killTheOther();
    expect(fake.editor.minibuffer.active?.prompt).toBe(
      "*shell* far is still loading; close it anyway? (y or n) ",
    );
    expect(() => fake.asked("closeSession")).toThrow();
  });
});

const programRunsIn = (name: string) =>
  `A program is running in ${name}; close it anyway? (y or n) `;

async function closeWith(close: () => void) {
  close();
  await fake.settle();
}

async function listBlocks() {
  const { requestId } = fake.asked("attachSession");
  const session = sessionOn(box, "s1");
  await fake.receive({ type: "sessionAttached", requestId, session, blocks: [] });
}

async function startProgram() {
  await listBlocks();
  await fake.receive({
    type: "blockStarted",
    block: {
      id: "b1",
      sessionId: "s1",
      line: "make",
      cwd: "/home/me",
      startedAt: 1,
      size: { cols: 80, rows: 24 },
      state: { status: "running" },
    },
  });
}

describe("the keys of a session's buffer", () => {
  it("may differ behind C-x from the keys of the other buffers", async () => {
    await fake.editor.load(`(define-key shell-mode-map "C-x k" 'start-shell)`, "init.lisp");
    const { globalMap } = fake.editor;
    expect(globalMap.lookup(["C-x", "k"])).toMatchObject({ command: "close-buffer" });
  });

  it("leaves every plain key to the command line", () => {
    for (const key of ["a", "RET", "TAB", "<up>", "C-a", "C-r"]) {
      expect(fake.editor.keys.pressFromKeyboard(key), key).not.toBe("handled");
    }
  });

  it("says that a chord typed after the row's Ctrl does nothing", () => {
    fake.editor.keys.toggleSticky("control");
    expect(fake.editor.keys.offerTypedText("q")).toBe(true);
    expect(fake.editor.echo).toBe("C-q is undefined");
  });

  it("opens the frame's keys after C-x", async () => {
    expect(fake.editor.keys.pressFromKeyboard("C-x")).toBe("handled");
    expect(fake.editor.keys.pending).toEqual(["C-x"]);
    fake.editor.keys.pressFromKeyboard("b");
    await fake.settle();
    expect(fake.editor.minibuffer.active).toBeDefined();
  });

  it("ends a half-typed key and a question by the row's Quit", async () => {
    const quit = async () => {
      const button = fake.editor.touchRow.find(({ label }) => label === "Quit");
      fake.editor.pressTouchButton(button!);
      await fake.settle();
    };
    fake.editor.keys.pressFromKeyboard("C-x");
    await quit();
    expect(fake.editor.keys.pending).toEqual([]);

    void fake.editor.runCommand("start-shell");
    await fake.settle();
    expect(fake.editor.minibuffer.active).toBeDefined();
    await quit();
    expect(fake.editor.minibuffer.active).toBeUndefined();
  });

  it("offers ESC, C-x, a command, a buffer and Quit in the row", () => {
    expect(fake.editor.touchRow.map(({ label }) => label)).toEqual([
      "ESC",
      "C-x",
      "Command",
      "Buffer",
      "Quit",
    ]);
  });
});
