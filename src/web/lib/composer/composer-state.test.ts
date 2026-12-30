import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { commandCandidate } from "../../../shared/command-candidate";
import type { Candidate, CompletionRequest, CompletionResult } from "../../../shared/completion";
import { fakeMachine } from "../../demo/fake-machine";
import { ComposerState, type ComposerOptions } from "./composer-state.svelte";

const timing = { debounceMs: 50, slowMs: 1000 };

function composerWith(options: ComposerOptions = {}) {
  const machine = fakeMachine();
  const onRun = vi.fn<(line: string) => void>();
  const complete = vi.fn((request: CompletionRequest) => machine.complete(request));
  const searchHistory = vi.fn((query: string, limit: number) =>
    machine.searchHistory(query, limit),
  );
  const composer = new ComposerState(
    { complete, searchHistory, onRun, onSave: vi.fn(), onForget: vi.fn() },
    { timing, ...options },
  );
  return { composer, onRun, complete, searchHistory };
}

const settle = () => vi.advanceTimersByTimeAsync(100);
const labels = (composer: ComposerState) => composer.offer?.candidates.map((each) => each.label);
const candidateNamed = (composer: ComposerState, label: string) => {
  const found = composer.offer?.candidates.find((each) => each.label === label);
  if (found === undefined) throw new Error(`no candidate ${label} in ${labels(composer)}`);
  return found;
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("the empty line", () => {
  test("offers the commands and the recent distinct lines", async () => {
    const { composer, searchHistory } = composerWith();
    await settle();
    expect(labels(composer)).toContain("git");
    expect(composer.groups.map((group) => group.kind)).toEqual(["command"]);
    expect(composer.recent).toEqual([
      "git status",
      "git checkout main",
      "ls -la src",
      "docker compose up -d",
      "ssh build-01",
      "git log --oneline --graph",
    ]);
    expect(searchHistory).toHaveBeenCalledWith("", 6);
  });

  test("is asked again once the composer is enabled, when it opened before the session", async () => {
    const machine = fakeMachine();
    let sessionReady = false;
    const complete = vi.fn((request: CompletionRequest) =>
      sessionReady ? machine.complete(request) : Promise.reject(new Error("no session")),
    );
    const searchHistory = vi.fn((query: string, limit: number) =>
      sessionReady ? machine.searchHistory(query, limit) : Promise.reject(new Error("no session")),
    );
    const composer = new ComposerState(
      { complete, searchHistory, onRun: vi.fn(), onSave: vi.fn(), onForget: vi.fn() },
      { timing },
    );
    composer.disabled = true;
    await settle();
    expect(composer.completions.status).toBe("failed");

    sessionReady = true;
    composer.disabled = false;
    await settle();

    expect(labels(composer)).toContain("git");
    expect(composer.recent).toContain("git status");
  });
});

describe("switching sessions", () => {
  function twoMachines() {
    let machine = "alpha";
    const candidate = (label: string) => ({
      insertText: label,
      label,
      kind: "value" as const,
      source: "files" as const,
      appendSpace: true,
    });
    const complete = vi.fn(async (request: CompletionRequest): Promise<CompletionResult> => ({
      replaceStart: request.cursor,
      replaceEnd: request.cursor,
      candidates: [candidate(`${machine}-file`)],
      truncated: false,
    }));
    const searchHistory = vi.fn(async () => [
      { line: `ls ${machine}`, cwd: "/", targetId: machine, ranAt: 1, exitCode: 0 },
    ]);
    const composer = new ComposerState(
      { complete, searchHistory, onRun: vi.fn(), onSave: vi.fn(), onForget: vi.fn() },
      { timing },
    );
    return { composer, moveTo: (next: string) => (machine = next) };
  }

  test("asks the new session for its candidates and recent lines at once", async () => {
    const { composer, moveTo } = twoMachines();
    composer.session = "on-alpha";
    await settle();
    expect(labels(composer)).toEqual(["alpha-file"]);
    expect(composer.recent).toEqual(["ls alpha"]);
    composer.openHistory();
    await settle();
    expect(composer.history.lines).toEqual(["ls alpha"]);

    moveTo("beta");
    composer.session = "on-beta";
    expect(labels(composer)).toBeUndefined();
    expect(composer.recent).toEqual([]);
    expect(composer.history.isOpen).toBe(false);
    expect(composer.history.lines).toEqual([]);
    await vi.advanceTimersByTimeAsync(0);

    expect(labels(composer)).toEqual(["beta-file"]);
    expect(composer.recent).toEqual(["ls beta"]);
  });

  test("keeps the half-built line of each session for its return", async () => {
    const { composer, moveTo } = twoMachines();
    composer.session = "on-alpha";
    composer.typed("git ch", 6);

    moveTo("beta");
    composer.session = "on-beta";
    expect(composer.line).toBe("");
    composer.typed("ls ", 3);

    moveTo("alpha");
    composer.session = "on-alpha";
    expect(composer.line).toBe("git ch");
    expect(composer.cursor).toBe(6);
  });

  test("keeps the line typed before the first session opened", () => {
    const { composer } = twoMachines();
    composer.typed("make", 4);
    composer.session = "on-alpha";
    expect(composer.line).toBe("make");
  });

  test("keeps the line while a closed session gives way to the next one", () => {
    const { composer } = twoMachines();
    composer.session = "on-alpha";
    composer.typed("make", 4);
    composer.session = undefined;
    composer.session = "on-alpha";
    expect(composer.line).toBe("make");
  });
});

describe("the nested menu", () => {
  test("three taps build git checkout main", async () => {
    const { composer } = composerWith();
    await settle();
    composer.choose(candidateNamed(composer, "git"));
    expect(composer.line).toBe("git ");
    await settle();
    expect(composer.groups.map((group) => group.kind)).toEqual(["subcommand", "flag"]);
    composer.choose(candidateNamed(composer, "checkout"));
    await settle();
    composer.choose(candidateNamed(composer, "main"));
    expect(composer.line).toBe("git checkout main ");
    expect(composer.cursor).toBe(18);
    expect(composer.chips?.map((chip) => chip.role)).toEqual(["command", "subcommand", "value"]);
  });

  test("a tap asks for the next level at once, without the debounce", async () => {
    const { composer, complete } = composerWith();
    await settle();
    composer.choose(candidateNamed(composer, "git"));
    expect(complete).toHaveBeenLastCalledWith({ line: "git ", cursor: 4 });
  });

  test("typing in the filter narrows at once and lands in the line", async () => {
    const { composer, complete } = composerWith({ line: "git " });
    await settle();
    composer.typeWord("ch");
    expect(composer.line).toBe("git ch");
    expect(labels(composer)).toEqual(["checkout", "cherry-pick"]);
    expect(complete).not.toHaveBeenLastCalledWith({ line: "git ch", cursor: 6 });
    await settle();
    expect(complete).toHaveBeenLastCalledWith({ line: "git ch", cursor: 6 });
  });

  test("the filter shows the word being built", async () => {
    const { composer } = composerWith({ line: "git ch" });
    expect(composer.wordBeingBuilt).toBe("ch");
    composer.typeWord("");
    expect(composer.line).toBe("git ");
  });

  test("the filter shows a quoted word unquoted and the line keeps it quoted", () => {
    const { composer } = composerWith({ line: "cat 'old files/'" });
    expect(composer.filterText).toBe("old files/");
    composer.typeInFilter("old files/a");
    expect(composer.line).toBe("cat 'old files/a'");
    composer.typeInFilter("old files/a b.txt ");
    expect(composer.line).toBe("cat 'old files/a b.txt' ");
  });

  test("a word with a line break in it is edited as it is spelled", () => {
    const { composer } = composerWith({ line: "cat $'two\\nlines'" });
    expect(composer.filterText).toBe("$'two\\nlines'");
    composer.typeInFilter("$'two\\nlines'/a");
    expect(composer.line).toBe("cat $'two\\nlines'/a");
  });

  test("a bare word in the filter lands in the line as typed", () => {
    const { composer } = composerWith({ line: "ls *.t" });
    expect(composer.filterText).toBe("*.t");
    composer.typeInFilter("*.txt");
    expect(composer.line).toBe("ls *.txt");
  });

  test("emptying the filter on a quoted word empties the word", () => {
    const { composer } = composerWith({ line: "cat 'a b'" });
    composer.typeInFilter("");
    expect(composer.line).toBe("cat ");
  });

  test("Enter in the filter takes the first candidate shown", async () => {
    const { composer } = composerWith({ line: "git stat" });
    await settle();
    composer.acceptWordBeingBuilt();
    expect(composer.line).toBe("git status ");
  });

  test("Enter in the filter with nothing offered ends the word", async () => {
    const { composer } = composerWith({ line: "git commit -m hello" });
    await settle();
    composer.acceptWordBeingBuilt();
    expect(composer.line).toBe("git commit -m hello ");
  });

  test("a new level folds the flags again", async () => {
    const { composer } = composerWith({ line: "git " });
    await settle();
    composer.toggleGroup("flag");
    expect(composer.groups.find((group) => group.kind === "flag")?.collapsed).toBe(false);
    composer.choose(candidateNamed(composer, "checkout"));
    await settle();
    expect(composer.groups.find((group) => group.kind === "flag")?.collapsed).toBe(true);
  });
});

describe("answers", () => {
  function controlledComposer() {
    const pending: { request: CompletionRequest; resolve(result: CompletionResult): void }[] = [];
    const failNext = { value: false };
    const complete = (request: CompletionRequest) =>
      new Promise<CompletionResult>((resolve, reject) => {
        if (failNext.value) reject(new Error("down"));
        else pending.push({ request, resolve });
      });
    const composer = new ComposerState(
      {
        complete,
        searchHistory: async () => [],
        onRun: () => {},
        onSave: () => {},
        onForget: () => {},
      },
      { timing },
    );
    return { composer, pending, failNext };
  }

  const resultWith = (start: number, label: string): CompletionResult => ({
    replaceStart: start,
    replaceEnd: start,
    candidates: [
      { insertText: label, label, kind: "command", source: "commands", appendSpace: true },
    ],
    truncated: false,
  });

  test("an answer the machine cut short is marked so until a narrower one comes", async () => {
    const { composer, pending } = controlledComposer();
    pending[0]!.resolve({ ...resultWith(0, "awk"), truncated: true });
    await settle();
    expect(composer.cutShort).toBe(true);
    composer.typeWord("w");
    await settle();
    pending.at(-1)!.resolve(resultWith(0, "wc"));
    await settle();
    expect(composer.cutShort).toBe(false);
  });

  test("a stale answer is dropped", async () => {
    const { composer, pending } = controlledComposer();
    composer.putLine("git ");
    composer.putLine("ls ");
    pending.at(-1)!.resolve(resultWith(3, "for-ls"));
    pending.at(-2)!.resolve(resultWith(4, "for-git"));
    await settle();
    expect(labels(composer)).toEqual(["for-ls"]);
  });

  test("an answer for another line is not offered while the new one is on its way", async () => {
    const { composer, pending } = controlledComposer();
    pending[0]!.resolve(resultWith(0, "git"));
    await settle();
    composer.putLine("git ");
    expect(composer.offer).toBeNull();
    expect(composer.completions.status).toBe("waiting");
  });

  test("a failure is a quiet state and can be retried", async () => {
    const { composer, pending, failNext } = controlledComposer();
    failNext.value = true;
    composer.putLine("git ");
    await settle();
    expect(composer.completions.status).toBe("failed");
    expect(composer.offer).toBeNull();
    failNext.value = false;
    composer.retry();
    pending.at(-1)!.resolve(resultWith(4, "status"));
    await settle();
    expect(labels(composer)).toEqual(["status"]);
  });

  test("a slow answer is marked slow", async () => {
    const { composer } = controlledComposer();
    composer.putLine("ssh ");
    await vi.advanceTimersByTimeAsync(1000);
    expect(composer.completions.status).toBe("slow");
  });
});

describe("modes", () => {
  test("switching keeps the line and the insertion point", () => {
    const { composer } = composerWith({ line: "git checkout main" });
    composer.moveCursor(12);
    composer.toggleMode();
    expect(composer.mode).toBe("type");
    expect([composer.line, composer.cursor]).toEqual(["git checkout main", 12]);
    composer.toggleMode();
    expect([composer.mode, composer.line, composer.cursor]).toEqual([
      "tap",
      "git checkout main",
      12,
    ]);
  });

  test("a switch of mode opens the folded composer", () => {
    const { composer } = composerWith({ mode: "type", line: "git log" });
    composer.folded = true;
    composer.toggleMode();
    expect([composer.mode, composer.folded, composer.line]).toEqual(["tap", false, "git log"]);
  });

  test("a line from history gets a gap after it in tap mode, not in type mode", () => {
    const tap = composerWith().composer;
    tap.putLine("git status");
    expect(tap.line).toBe("git status ");
    const type = composerWith({ mode: "type" }).composer;
    type.putLine("git status");
    expect(type.line).toBe("git status");
  });

  test("the type menu opens on typing and closes with Escape until the next edit", async () => {
    const { composer } = composerWith({ mode: "type" });
    composer.typed("git ch", 6);
    await settle();
    expect(composer.menuOpen).toBe(true);
    composer.closeMenu();
    expect(composer.menuOpen).toBe(false);
    composer.typed("git che", 7);
    await settle();
    expect(composer.menuOpen).toBe(true);
  });

  test("the type menu stays shut when the only candidate is already typed", async () => {
    const { composer } = composerWith({ mode: "type" });
    composer.typed("git status", 10);
    await settle();
    expect(composer.menuOpen).toBe(false);
  });
});

describe("Tab", () => {
  test("completes the common prefix, then cycles, and Shift-Tab goes back", async () => {
    const { composer } = composerWith({ mode: "type" });
    composer.typed("git ch", 6);
    await composer.tab();
    expect(composer.line).toBe("git che");
    await composer.tab();
    expect(composer.line).toBe("git checkout");
    expect(composer.tabIndex).toBe(0);
    await composer.tab();
    expect(composer.line).toBe("git cherry-pick");
    await composer.tab();
    expect(composer.line).toBe("git checkout");
    await composer.tab(-1);
    expect(composer.line).toBe("git cherry-pick");
  });

  test("a single candidate is completed with its space", async () => {
    const { composer } = composerWith({ mode: "type" });
    composer.typed("git stat", 8);
    await composer.tab();
    expect(composer.line).toBe("git status ");
  });

  test("the cycle keeps its list while it runs and ends with the next edit", async () => {
    const { composer } = composerWith({ mode: "type" });
    composer.typed("git che", 7);
    await composer.tab();
    expect(composer.menu.map((each) => each.label)).toEqual(["checkout", "cherry-pick"]);
    composer.typed("git checkout ", 13);
    expect(composer.tabCycle).toBeNull();
    expect(composer.tabIndex).toBe(-1);
  });

  test("Escape ends the cycle and keeps the line", async () => {
    const { composer } = composerWith({ mode: "type" });
    composer.typed("git che", 7);
    await composer.tab();
    composer.closeMenu();
    expect(composer.line).toBe("git checkout");
    expect(composer.tabCycle).toBeNull();
  });
});

describe("history walking", () => {
  test("Up goes back through history and Down comes back to the draft", async () => {
    const { composer } = composerWith({ mode: "type" });
    composer.typed("echo draft", 10);
    await composer.historyOlder();
    expect(composer.line).toBe("git status");
    await composer.historyOlder();
    expect(composer.line).toBe("git checkout main");
    await composer.historyNewer();
    expect(composer.line).toBe("git status");
    await composer.historyNewer();
    expect(composer.line).toBe("echo draft");
    await composer.historyNewer();
    expect(composer.line).toBe("echo draft");
  });

  test("an edit starts a new walk from the edited line", async () => {
    const { composer } = composerWith({ mode: "type" });
    await composer.historyOlder();
    composer.typed("git status -s", 13);
    await composer.historyNewer();
    expect(composer.line).toBe("git status -s");
    await composer.historyOlder();
    expect(composer.line).toBe("git status");
  });

  test("a line that comes after a switch to tapping is not put there", async () => {
    const { composer } = composerWith({ mode: "type", line: "echo " });
    const walk = composer.historyOlder();
    composer.setMode("tap");
    await walk;
    expect(composer.line).toBe("echo ");
  });

  test("walking keeps the menu shut", async () => {
    const { composer } = composerWith({ mode: "type" });
    await composer.historyOlder();
    await settle();
    expect(composer.menuOpen).toBe(false);
  });
});

describe("chips", () => {
  test("a selected word lists the candidates for its place and a tap swaps it", async () => {
    const { composer } = composerWith({ line: "git checkout main" });
    composer.selectChip(4);
    expect(composer.selectedChip?.token.text).toBe("checkout");
    await settle();
    const swap = composer.alternativeCandidates?.find((each) => each.label === "switch");
    expect(swap).toBeDefined();
    composer.swapSelectedChip(swap!.insertText, swap!.kind);
    expect(composer.line).toBe("git switch main");
    expect(composer.selectedChip).toBeNull();
    expect(composer.chips?.[1]?.role).toBe("subcommand");
  });

  test("alternatives are grouped like the panel", async () => {
    const { composer } = composerWith({ line: "git checkout main" });
    composer.selectChip(4);
    await settle();
    expect(composer.alternativeGroups.map((group) => group.kind)).toEqual(["subcommand", "flag"]);
  });

  test("a chip can be edited and deleted", () => {
    const { composer } = composerWith({ line: "git checkout main" });
    composer.selectChip(13);
    composer.editSelectedChip("develop");
    expect(composer.line).toBe("git checkout develop");
    composer.selectChip(4);
    composer.deleteSelectedChip();
    expect(composer.line).toBe("git develop");
  });

  test("an edit to nothing deletes the chip", () => {
    const { composer } = composerWith({ line: "ls -la src" });
    composer.selectChip(3);
    composer.editSelectedChip("  ");
    expect(composer.line).toBe("ls src");
  });

  test("an edit keeps the space a backslash makes part of the word", () => {
    const { composer } = composerWith({ line: "touch a\\  b" });
    composer.selectChip(6);
    composer.editSelectedChip(" c\\   ");
    expect(composer.line).toBe("touch c\\  b");
  });

  test("tapping the selected chip again lets it go", () => {
    const { composer } = composerWith({ line: "ls -la" });
    composer.selectChip(3);
    composer.selectChip(3);
    expect(composer.selectedChip).toBeNull();
  });

  test("an operator chip offers the other operators", () => {
    const { composer, complete } = composerWith({ line: "ls | wc" });
    const callsBefore = complete.mock.calls.length;
    composer.selectChip(3);
    expect(composer.alternativeOperators).toEqual(["&&", "||", ";", "&"]);
    expect(complete.mock.calls.length).toBe(callsBefore);
    composer.swapSelectedChip("&&");
    expect(composer.line).toBe("ls && wc");
  });

  test("the insertion point can move after a chip and back to the end", () => {
    const { composer } = composerWith({ line: "git checkout main" });
    composer.selectChip(4);
    composer.insertAfterSelectedChip();
    expect(composer.cursor).toBe(13);
    expect(composer.caret).toBe(2);
    composer.moveCursorToEnd();
    expect(composer.line).toBe("git checkout main ");
    expect(composer.cursor).toBe(18);
  });

  test("a line that is not structured has no chips", () => {
    expect(composerWith({ line: "if true; then ls; fi" }).composer.chips).toBeNull();
  });
});

describe("the filter beside a word of several lines", () => {
  test.each(["'one\ntwo'", "one"])("%j and Add after start a word of its own", (word) => {
    const { composer } = composerWith({ line: `echo ${word} three` });
    composer.selectChip("echo ".length);
    composer.insertAfterSelectedChip();
    composer.typeInFilter("x");
    composer.typeInFilter("xy");
    expect(composer.line).toBe(`echo ${word} xy three`);
  });

  test("starts the next word before the one that follows", () => {
    const { composer } = composerWith({ line: "echo 'one\ntwo' three" });
    composer.moveCursor("echo 'one\ntwo'".length);
    composer.typeInFilter("x");
    expect(composer.line).toBe("echo 'one\ntwo' x three");
  });

  test("goes on with a word that only continues on the next line", () => {
    const { composer } = composerWith({ line: "cat foo\\\nbar" });
    expect(composer.filterText).toBe("foobar");
    composer.typeInFilter("foobar.txt");
    expect(composer.line).toBe("cat foobar.txt");
  });
});

describe("a chip selected while a text is written", () => {
  test.each(["commit", "file"])("%s is selected with the text in the line", (word) => {
    const line = "git commit -m file";
    const { composer } = composerWith({ line });
    composer.moveCursor("git commit -m ".length);
    composer.openLiteral();
    composer.whileEditing(() => composer.addLiteralWord("Fix the typo"));
    composer.selectChip(line.indexOf(word));
    expect(composer.line).toBe("git commit -m 'Fix the typo' file");
    expect(composer.selectedChip?.token.text).toBe(word);
    expect(composer.literalOpen).toBe(false);
  });
});

describe("words and operators", () => {
  test("a literal word goes in quoted as one argument", () => {
    const { composer } = composerWith({ line: "git commit -m " });
    composer.openLiteral();
    expect(composer.literalOpen).toBe(true);
    composer.addLiteralWord("fix the build, it's red");
    expect(composer.line).toBe("git commit -m 'fix the build, it'\\''s red' ");
    expect(composer.literalOpen).toBe(false);
  });

  test("the literal field starts from the word being built, unquoted", () => {
    expect(composerWith({ line: "grep 'TODO" }).composer.literalInitial).toBe("TODO");
  });

  test("after an operator the candidates are commands again", async () => {
    const { composer } = composerWith({ line: "ls -la" });
    composer.addOperator("|");
    expect(composer.line).toBe("ls -la | ");
    await settle();
    expect(composer.groups.map((group) => group.kind)).toEqual(["command"]);
  });

  test("remove last word leaves a gap for the next one in tap mode", () => {
    const { composer } = composerWith({ line: "git checkout main" });
    composer.removeLastWord();
    expect(composer.line).toBe("git checkout ");
  });

  test("clear empties the line", () => {
    const { composer } = composerWith({ line: "git checkout main" });
    composer.clear();
    expect([composer.line, composer.cursor]).toEqual(["", 0]);
  });
});

describe("run", () => {
  test("runs the line and clears it", () => {
    const { composer, onRun } = composerWith({ line: "git status" });
    expect(composer.run()).toBe("ran");
    expect(onRun).toHaveBeenCalledWith("git status");
    expect(composer.line).toBe("");
  });

  test("the gap left after the last tap does not run", () => {
    const { composer, onRun } = composerWith({ line: "git checkout main " });
    composer.run();
    expect(onRun).toHaveBeenCalledWith("git checkout main");
  });

  test("spaces typed into an empty filter are ignored", () => {
    const { composer } = composerWith({ line: "git " });
    composer.typeWord("  ");
    expect(composer.line).toBe("git ");
  });

  test("an empty line is refused", () => {
    const { composer, onRun } = composerWith({ line: "   " });
    expect(composer.canRun).toBe(false);
    expect(composer.run()).toBe("refused");
    expect(onRun).not.toHaveBeenCalled();
  });

  test("a disabled composer does not run", () => {
    const { composer, onRun } = composerWith({ line: "ls" });
    composer.disabled = true;
    expect(composer.run()).toBe("refused");
    expect(composer.runAtOnce("ls")).toBe("refused");
    expect(onRun).not.toHaveBeenCalled();
  });

  test("an unfinished line is held back once, and the second tap runs it", () => {
    const { composer, onRun } = composerWith({ line: "ls |" });
    expect(composer.looksUnfinished).toBe(true);
    expect(composer.run()).toBe("held");
    expect(composer.runHeld).toBe(true);
    expect(onRun).not.toHaveBeenCalled();
    expect(composer.run()).toBe("ran");
    expect(onRun).toHaveBeenCalledWith("ls |");
  });

  test("an edit after the hold asks again", () => {
    const { composer, onRun } = composerWith({ line: "echo 'a" });
    composer.run();
    composer.typeWord("'ab");
    expect(composer.runHeld).toBe(false);
    expect(composer.run()).toBe("held");
    expect(onRun).not.toHaveBeenCalled();
  });

  test("the line that ran goes to the top of the recent lines at once", async () => {
    const { composer } = composerWith({ line: "uptime" });
    await settle();
    composer.run();
    expect(composer.recent[0]).toBe("uptime");
  });

  test("the line that ran stays on top while the history has not recorded it yet", async () => {
    const { composer } = composerWith({ line: "uptime" });
    await settle();
    composer.run();
    await settle();
    expect(composer.recent[0]).toBe("uptime");
    composer.runAtOnce("hostname");
    await settle();
    expect(composer.recent.slice(0, 2)).toEqual(["hostname", "uptime"]);
  });

  test("a line that ran past the composer is recent once the lines are reloaded", async () => {
    const { composer, searchHistory } = composerWith();
    await settle();
    const made = { cwd: "/srv", targetId: "local", ranAt: 1, exitCode: 0 };
    searchHistory.mockResolvedValue([{ line: "mkdir -- /srv/docs", ...made }]);
    composer.reloadRecent();
    await settle();
    expect(composer.recent).toEqual(["mkdir -- /srv/docs"]);
  });

  test("a recent line runs at once without touching the composer", () => {
    const { composer, onRun } = composerWith({ line: "" });
    expect(composer.runAtOnce("git status")).toBe("ran");
    expect(onRun).toHaveBeenCalledWith("git status");
    expect(composer.line).toBe("");
  });
});

test("the walk through the history goes on after the caret moved in a line", async () => {
  const { composer } = composerWith();
  await composer.historyOlder();
  const newest = composer.line;
  composer.moveCursor(1);
  await composer.historyOlder();
  const second = composer.line;
  expect(second).not.toBe(newest);
  composer.moveCursor(1);
  await composer.historyNewer();
  expect(composer.line).toBe(newest);
});

describe("the bound line", () => {
  test("a line set from outside puts the insertion point at its end", () => {
    const { composer, complete } = composerWith();
    composer.adoptLine("ls -la");
    expect([composer.line, composer.cursor]).toEqual(["ls -la", 6]);
    expect(complete).toHaveBeenLastCalledWith({ line: "ls -la", cursor: 6 });
  });

  test("the same line from outside changes nothing", () => {
    const { composer } = composerWith({ line: "ls -la" });
    composer.moveCursor(2);
    composer.adoptLine("ls -la");
    expect(composer.cursor).toBe(2);
  });
});

describe("the history palette", () => {
  test("searches and puts the picked line in the composer", async () => {
    const { composer, searchHistory } = composerWith();
    composer.openHistory();
    await settle();
    expect(composer.history.lines).toHaveLength(10);
    composer.history.search("docker");
    expect(composer.history.lines).toEqual(["docker compose up -d", "docker ps"]);
    await settle();
    expect(searchHistory).toHaveBeenLastCalledWith("docker", 50);
    composer.pickFromHistory("docker ps");
    expect(composer.history.isOpen).toBe(false);
    expect(composer.line).toBe("docker ps ");
  });
});

test("text for the next argument leaves a word with a line break as it is", () => {
  const { composer } = composerWith({ line: "cat $'two\\nlines'" });
  composer.openLiteral();
  expect(composer.literalInitial).toBe("");
  composer.addLiteralWord("a b");
  expect(composer.line).toBe("cat $'two\\nlines' 'a b' ");
});

test("text for the next argument never lands inside a word with a line break", () => {
  const { composer } = composerWith({ line: "cat $'two\\nlines'" });
  composer.moveCursor("cat $'two\\n".length);
  composer.openLiteral();
  expect(composer.literalInitial).toBe("");
  composer.addLiteralWord("a b");
  expect(composer.line).toBe("cat $'two\\nlines' 'a b' ");
});

describe("a word added from outside", () => {
  test("goes in where the cursor is", () => {
    const { composer } = composerWith({ line: "cp destination" });
    composer.moveCursor(2);
    expect(composer.addWord("source")).toBe(true);
    expect(composer.line).toBe("cp source destination");
    expect(composer.cursor).toBe("cp source".length);
  });

  test("leaves a line it cannot join as it was", () => {
    const { composer } = composerWith({ line: "cat first\\" });
    expect(composer.addWord("second")).toBe(false);
    expect(composer.addPickedWord("second")).toBe(false);
    expect(composer.line).toBe("cat first\\");
  });

  test.each(["addWord", "addPickedWord"] as const)(
    "%s comes after the edit that was open",
    (add) => {
      const { composer } = composerWith({ line: "echo " });
      const stop = composer.whileEditing(() => composer.addLiteralWord("to copy:"));
      composer[add]("source");
      expect(composer.line.trimEnd()).toBe("echo 'to copy:' source");
      stop();
      composer[add]("again");
      expect(composer.line.trimEnd()).toBe("echo 'to copy:' source again");
    },
  );
});

describe("what a slide can pick", () => {
  const names = (candidates: readonly Candidate[]) => candidates.map(({ label }) => label);

  function answeredWith(answer: Partial<CompletionResult>, options: ComposerOptions = {}) {
    const complete = async ({ cursor }: CompletionRequest): Promise<CompletionResult> => ({
      replaceStart: cursor,
      replaceEnd: cursor,
      candidates: [],
      truncated: false,
      ...answer,
    });
    return new ComposerState(
      {
        complete,
        searchHistory: async () => [],
        onRun: vi.fn(),
        onSave: vi.fn(),
        onForget: vi.fn(),
      },
      { timing, ...options },
    );
  }

  const file = (label: string): Candidate => ({
    insertText: label,
    label,
    kind: "file",
    source: "files",
    appendSpace: true,
  });

  test("leaves the flags out while their group is folded", async () => {
    const { composer } = composerWith({ line: "git " });
    await settle();
    const flags = composer.offer!.candidates.filter(({ kind }) => kind === "flag");
    expect(flags.length).toBeGreaterThan(0);
    const flagsPicked = () => composer.pickable.filter(({ kind }) => kind === "flag");
    expect(flagsPicked()).toEqual([]);
    composer.toggleGroup("flag");
    expect(flagsPicked()).toEqual(flags);
  });

  test("is every member of a group, more than the panel's twelve", async () => {
    const files = Array.from({ length: 30 }, (_, index) => file(`file-${index}`));
    const composer = answeredWith({ candidates: files }, { line: "cat " });
    await settle();
    expect(composer.groups[0]!.shown).toHaveLength(12);
    expect(composer.pickable).toEqual(files);
  });

  test("is nothing with a chip selected, a text open, in type mode or disabled", async () => {
    const { composer } = composerWith({ line: "git " });
    await settle();
    expect(composer.pickable.length).toBeGreaterThan(0);

    composer.selectChip(0);
    expect(composer.pickable).toEqual([]);
    expect(composer.everyPickable).toEqual([]);
    composer.deselectChip();
    expect(composer.pickable.length).toBeGreaterThan(0);

    composer.openLiteral();
    expect(composer.pickable).toEqual([]);
    composer.closeLiteral();

    composer.setMode("type");
    expect(composer.pickable).toEqual([]);
    composer.setMode("tap");
    expect(composer.pickable.length).toBeGreaterThan(0);

    composer.disabled = true;
    expect(composer.pickable).toEqual([]);
  });

  test("is every known command holding the text when the answer was cut short", async () => {
    const composer = answeredWith(
      { replaceStart: 0, replaceEnd: 1, candidates: [commandCandidate("git")], truncated: true },
      { line: "g" },
    );
    composer.commandNames = ["agit", "git", "gzip", "ls"];
    await settle();
    expect(composer.cutShort).toBe(true);
    expect(names(composer.pickable)).toEqual(["git"]);
    expect(names(composer.everyPickable)).toEqual(["agit", "git", "gzip"]);
    expect(composer.everyPickableCutShort).toBe(false);
  });

  test("is every known command holding the text before the answer for it is in", async () => {
    const composer = answeredWith(
      { replaceStart: 0, replaceEnd: 1, candidates: [commandCandidate("git")], truncated: true },
      { line: "g" },
    );
    composer.commandNames = ["agit", "git", "gitk", "gzip"];
    await settle();
    composer.typeWord("gi");
    expect(names(composer.pickable)).toEqual(["git"]);
    expect(names(composer.everyPickable)).toEqual(["agit", "git", "gitk"]);
  });

  test("is what the panel holds when the answer is whole or no names are known", async () => {
    const whole = answeredWith({ candidates: [commandCandidate("git")] });
    whole.commandNames = ["git", "ls"];
    const unknown = answeredWith({ candidates: [commandCandidate("git")], truncated: true });
    await settle();
    expect(names(whole.everyPickable)).toEqual(["git"]);
    expect(whole.everyPickableCutShort).toBe(false);
    expect(names(unknown.everyPickable)).toEqual(["git"]);
    expect(unknown.everyPickableCutShort).toBe(true);
  });

  test("is the first files of a folder whose answer was cut short", async () => {
    const composer = answeredWith({ candidates: [file("a"), file("b")], truncated: true });
    composer.commandNames = ["git", "ls"];
    await settle();
    expect(composer.everyPickable).toEqual(composer.pickable);
    expect(names(composer.everyPickable)).toEqual(["a", "b"]);
    expect(composer.everyPickableCutShort).toBe(true);
  });

  test("goes into the line and unfolds the composer", async () => {
    const { composer, onRun } = composerWith();
    await settle();
    composer.folded = true;
    composer.pick(candidateNamed(composer, "git"));
    expect(composer.folded).toBe(false);
    expect(composer.line).toBe("git ");
    expect(onRun).not.toHaveBeenCalled();
  });

  test("shows the line as it will read", async () => {
    const { composer } = composerWith({ line: "gi | wc" });
    composer.moveCursor(2);
    await settle();
    expect(composer.lineAround(candidateNamed(composer, "git"))).toEqual({
      before: "",
      word: "git",
      after: " | wc",
    });
  });

  test("shows the space a pick puts before the next word", async () => {
    const composer = answeredWith({ candidates: [file("a")] }, { line: "cat b" });
    composer.selectChip(0);
    composer.insertAfterSelectedChip();
    await settle();
    expect(composer.lineAround(file("a"))).toEqual({ before: "cat ", word: "a", after: " b" });
    composer.pick(file("a"));
    expect(composer.line).toBe("cat a b");
  });
});

describe("a swipe on the keys", () => {
  const names = (candidates: readonly Candidate[] | undefined) =>
    candidates?.map(({ label }) => label);
  const theseFirst =
    (...wanted: string[]) =>
    (words: readonly Candidate[]) =>
      wanted.map((label) => {
        const word = words.find((each) => each.label === label);
        if (word === undefined) throw new Error(`${label} cannot be swiped`);
        return word;
      });
  const chipTexts = (composer: ComposerState) => composer.chips?.map(({ token }) => token.text);

  async function swipedLine(line: string, ...wanted: string[]) {
    const made = composerWith({ line });
    await settle();
    expect(await made.composer.addSwiped(theseFirst(...wanted))).toBe("added");
    return made;
  }

  test("the panel starts on the list, or on what the options say", () => {
    expect(composerWith().composer.panelBody).toBe("list");
    expect(composerWith({ panelBody: "keys" }).composer.panelBody).toBe("keys");
  });

  test("may pick the flags while their group is folded, but no word under two letters", async () => {
    const { composer } = composerWith({ line: "git commit " });
    await settle();
    expect(names(composer.offer?.candidates)).toEqual(expect.arrayContaining(["-m", "--amend"]));
    expect(names(composer.swipeable)).toEqual(expect.arrayContaining(["--amend", "--no-edit"]));
    expect(names(composer.swipeable)).not.toContain("-m");
  });

  test("may pick every command, the offered ones first and each once", async () => {
    const composer = new ComposerState(
      {
        complete: async ({ cursor }) => ({
          replaceStart: 0,
          replaceEnd: cursor,
          candidates: ["zip", "git"].map(commandCandidate),
          truncated: true,
        }),
        searchHistory: async () => [],
        onRun: vi.fn(),
        onSave: vi.fn(),
        onForget: vi.fn(),
      },
      { timing },
    );
    composer.commandNames = ["cat", "git", "w", "zip"];
    await settle();
    expect(names(composer.swipeable)).toEqual(["zip", "git", "cat"]);
  });

  test("may pick nothing with a chip selected, a text open, in type mode or disabled", async () => {
    const { composer } = composerWith({ line: "git " });
    await settle();
    expect(composer.swipeable.length).toBeGreaterThan(0);

    composer.selectChip(0);
    expect(composer.swipeable).toEqual([]);
    composer.deselectChip();

    composer.openLiteral();
    expect(composer.swipeable).toEqual([]);
    composer.closeLiteral();

    composer.setMode("type");
    expect(composer.swipeable).toEqual([]);
    composer.setMode("tap");

    composer.disabled = true;
    expect(composer.swipeable).toEqual([]);
  });

  test("a tapped key types into the filter and space ends the word", async () => {
    const { composer } = composerWith({ line: "git " });
    await settle();
    composer.typeOnKeys("c");
    composer.typeOnKeys("h");
    expect(composer.filterText).toBe("ch");
    expect(labels(composer)).toEqual(["checkout", "cherry-pick"]);
    composer.typeOnKeys(" ");
    expect(composer.line).toBe("git ch ");
    composer.typeOnKeys(" ");
    expect(composer.line).toBe("git ch ");
  });

  test.each([
    ["git ch", "git c"],
    ["git c", "git "],
    ["git ", ""],
    ["git status ", "git "],
    ["echo 'one\ntw", "echo 'one\nt"],
    ["cat a/😀", "cat a/"],
  ])("erase at the end of %j leaves %j", (line, left) => {
    const { composer } = composerWith({ line });
    composer.eraseOnKeys();
    expect(composer.line).toBe(left);
  });

  test("erase at the end of `cat 'a b'` keeps the space in the word", () => {
    const { composer } = composerWith({ line: "cat 'a b'" });
    composer.eraseOnKeys();
    expect(chipTexts(composer)).toHaveLength(2);
    expect(composer.filterText).toBe("a ");
  });

  test("adds the best word and holds up to six others", async () => {
    const wanted = ["commit", "clone", "checkout", "fetch", "log", "merge", "pull", "push"];
    const { composer, onRun } = await swipedLine("git co", "commit");
    expect(composer.line).toBe("git commit ");
    expect(composer.swiped?.others).toEqual([]);
    expect(onRun).not.toHaveBeenCalled();

    const { composer: another } = await swipedLine("git ", ...wanted);
    expect(another.swiped).toMatchObject({
      before: { line: "git ", cursor: 4 },
      added: { label: "commit" },
    });
    expect(names(another.swiped?.others)).toEqual(wanted.slice(1, 7));
  });

  test("remembers the kind of the word it adds", async () => {
    const { composer } = await swipedLine("git ", "commit");
    expect(composer.chips?.map((chip) => chip.role)).toEqual(["command", "subcommand"]);
  });

  test("adds nothing when no word fits", async () => {
    const { composer } = composerWith({ line: "git " });
    await settle();
    expect(await composer.addSwiped(() => [])).toBe("nothing fits");
    expect(composer.line).toBe("git ");
    expect(composer.swiped).toBeNull();
  });

  test("waits for what the machine offers to the line as it stands", async () => {
    const { composer } = composerWith({ line: "git " });
    await settle();
    composer.choose(candidateNamed(composer, "commit"));
    const bestFirst = vi.fn(theseFirst("--amend"));
    const outcome = composer.addSwiped(bestFirst);
    expect(bestFirst).not.toHaveBeenCalled();
    await settle();
    expect(await outcome).toBe("added");
    expect(composer.line).toBe("git commit --amend ");
  });

  test.each<[string, (composer: ComposerState) => void]>([
    ["line", (composer) => composer.typeOnKeys("s")],
    ["cursor", (composer) => composer.moveCursor(0)],
  ])("adds nothing once the %s changed while it waited", async (_what, change) => {
    const { composer } = composerWith({ line: "git " });
    const outcome = composer.addSwiped(theseFirst("commit"));
    change(composer);
    const { line } = composer;
    await settle();
    expect(await outcome).toBe("line moved on");
    expect(composer.line).toBe(line);
    expect(composer.swiped).toBeNull();
  });

  test("adds nothing when the machine does not answer", async () => {
    const composer = new ComposerState(
      {
        complete: () => Promise.reject(new Error("no session")),
        searchHistory: async () => [],
        onRun: vi.fn(),
        onSave: vi.fn(),
        onForget: vi.fn(),
      },
      { timing },
    );
    const outcome = composer.addSwiped(theseFirst("git"));
    await settle();
    expect(await outcome).toBe("line moved on");
    expect(composer.line).toBe("");
  });

  test("a second one waits for the first and is added after it", async () => {
    const { composer } = composerWith();
    const outcomes = [
      composer.addSwiped(theseFirst("git")),
      composer.addSwiped(theseFirst("commit")),
    ];
    await settle();
    expect(await Promise.all(outcomes)).toEqual(["added", "added"]);
    expect(composer.line).toBe("git commit ");
  });

  test("a change of the line drops every one that waits", async () => {
    const { composer } = composerWith();
    const outcomes = [
      composer.addSwiped(theseFirst("git")),
      composer.addSwiped(theseFirst("commit")),
    ];
    composer.typeOnKeys("l");
    await settle();
    expect(await Promise.all(outcomes)).toEqual(["line moved on", "line moved on"]);
    expect(composer.line).toBe("l");
  });

  test("space keeps the space that erase left at the end of a quoted word", async () => {
    const { composer } = composerWith({ line: "cat 'a b'" });
    await settle();
    composer.eraseOnKeys();
    expect(composer.line).toBe("cat 'a '");
    composer.typeOnKeys(" ");
    expect(composer.line).toBe("cat 'a ' ");
  });

  test("one that waits behind a swipe that fits nothing is not added in its place", async () => {
    const { composer } = composerWith();
    const outcomes = [composer.addSwiped(() => []), composer.addSwiped(theseFirst("git"))];
    await settle();
    expect(await Promise.all(outcomes)).toEqual(["nothing fits", "nothing fits"]);
    expect(composer.line).toBe("");
    expect(await composer.addSwiped(theseFirst("git"))).toBe("added");
  });

  test("erase drops only the one that waits last", async () => {
    const { composer } = composerWith();
    await settle();
    await composer.addSwiped(theseFirst("git"));
    const outcomes = [
      composer.addSwiped(theseFirst("commit")),
      composer.addSwiped(theseFirst("--amend")),
    ];
    composer.eraseOnKeys();
    await settle();
    expect(await Promise.all(outcomes)).toEqual(["added", "line moved on"]);
    expect(composer.line).toBe("git commit ");
  });

  test("one made after a change of the line does not wait for the dropped ones", async () => {
    const { composer } = composerWith();
    const dropped = composer.addSwiped(theseFirst("git"));
    composer.typeOnKeys("l");
    const next = composer.addSwiped(theseFirst("ls"));
    await settle();
    expect(await Promise.all([dropped, next])).toEqual(["line moved on", "added"]);
    expect(composer.line).toBe("ls ");
  });

  test("one of the others takes the place of the swiped word", async () => {
    const { composer } = await swipedLine("git ", "commit", "clone", "checkout");
    composer.takeInstead(composer.swiped!.others[1]!);
    expect(composer.line).toBe("git checkout ");
    expect(composer.chips?.map((chip) => chip.role)).toEqual(["command", "subcommand"]);
    expect(composer.swiped?.added.label).toBe("checkout");
    expect(names(composer.swiped?.others)).toEqual(["clone", "commit"]);

    composer.takeInstead(composer.swiped!.others[1]!);
    expect(composer.line).toBe("git commit ");
  });

  test("erase right after it takes the word back, with what was typed before it", async () => {
    const { composer } = await swipedLine("git co", "commit");
    composer.eraseOnKeys();
    expect(composer.line).toBe("git co");
    expect(composer.cursor).toBe(6);
    composer.eraseOnKeys();
    expect(composer.line).toBe("git c");
  });

  test.each<[string, (composer: ComposerState) => void]>([
    ["a typed key", (composer) => composer.typeOnKeys("-")],
    ["a moved cursor", (composer) => composer.moveCursor(3)],
    ["an operator", (composer) => composer.addOperator("|")],
    ["another folder", (composer) => composer.movedTo("s1", "/etc")],
    ["another session", (composer) => composer.movedTo("s2", "/srv")],
    ["another panel body", (composer) => composer.showInThePanel("list")],
  ])("%s ends its other words and its preview", async (_what, change) => {
    const { composer } = composerWith({ line: "git " });
    composer.movedTo("s1", "/srv");
    await settle();
    await composer.addSwiped(theseFirst("commit", "clone"));
    composer.swipePreview = composer.swiped!.others[0]!;
    change(composer);
    expect(composer.swiped).toBeNull();
    expect(composer.swipePreview).toBeNull();
  });
});
