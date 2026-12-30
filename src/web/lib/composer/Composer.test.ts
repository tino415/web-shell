import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import type { CompletionRequest, CompletionResult } from "../../../shared/completion";
import { maxLineLength } from "../../../shared/line-limit";
import { fakeMachine } from "../../demo/fake-machine";
import Composer from "./Composer.svelte";
import type { ComposerProps } from "./contract";

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

beforeEach(() => {
  onDevice("(pointer: coarse)");
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
    },
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const tallScreen = "(min-height: 560px)";

function onDevice(...matching: string[]) {
  onScreen(tallScreen, ...matching);
}

function onScreen(...matching: string[]) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: matching.includes(query),
    addEventListener() {},
    removeEventListener() {},
  }));
}

function renderComposer(line = "", savedLines: string[] = [], more: Partial<ComposerProps> = {}) {
  const machine = fakeMachine();
  const onRun = vi.fn<(line: string) => void>();
  const onSave = vi.fn<(line: string) => void>();
  const onForget = vi.fn<(line: string) => void>();
  const { rerender, component } = render(Composer, {
    props: {
      line,
      cwd: machine.cwd,
      home: machine.home,
      disabled: false,
      savedLines,
      complete: machine.complete,
      searchHistory: machine.searchHistory,
      onRun,
      onSave,
      onForget,
      ...more,
    },
  });
  return { onRun, onSave, onForget, rerender, component };
}

const chipNames = () =>
  within(screen.getByRole("group", { name: "Command line" }))
    .getAllByRole("button", { pressed: false })
    .map((chip) => chip.getAttribute("aria-label"));

const tap = async (name: string) => fireEvent.click(await screen.findByRole("button", { name }));

describe("tap mode", () => {
  test("three taps build git checkout main, and Run runs it", async () => {
    const { onRun } = renderComposer();
    await tap("git");
    await tap("checkout");
    await tap("main");
    expect(chipNames()).toEqual(["git, command", "checkout, subcommand", "main, value"]);
    await fireEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(onRun).toHaveBeenCalledWith("git checkout main");
  });

  test("tapping a chip lists its siblings and a tap swaps it", async () => {
    renderComposer("git checkout main");
    await tap("checkout, argument");
    expect(screen.getByRole("region", { name: "checkout, argument" })).toBeTruthy();
    await tap("7 more subcommands");
    await tap("switch");
    await waitFor(() =>
      expect(chipNames()).toEqual(["git, command", "switch, subcommand", "main, argument"]),
    );
  });

  test("a chip can be deleted", async () => {
    renderComposer("ls -la src");
    await tap("-la, flag");
    await tap("Delete");
    expect(chipNames()).toEqual(["ls, command", "src, argument"]);
  });

  test("the empty line lists recent lines to put in the composer or run at once", async () => {
    const { onRun } = renderComposer();
    const recent = await screen.findByRole("region", { name: /^Recent/ });
    await fireEvent.click(within(recent).getByRole("button", { name: "Run git status" }));
    expect(onRun).toHaveBeenCalledWith("git status");
    await fireEvent.click(within(recent).getByRole("button", { name: "ls -la src" }));
    expect(chipNames()).toEqual(["ls, command", "-la, flag", "src, argument"]);
    expect(onRun).toHaveBeenCalledTimes(1);
  });

  test("a recent line that deletes files has no run button, and a saved one has", async () => {
    const deletes = "rm -rf -- /tmp/build";
    const makes = "mkdir -- /tmp/build";
    const recentLines = [deletes, makes].map((line) => ({
      line,
      cwd: "/",
      targetId: "local",
      ranAt: 1,
      exitCode: 0,
    }));
    renderComposer("", [deletes], { searchHistory: async () => recentLines });
    const saved = await screen.findByRole("region", { name: /^Saved/ });
    const recent = await screen.findByRole("region", { name: /^Recent/ });
    expect(within(recent).getByRole("button", { name: deletes })).toBeTruthy();
    expect(within(recent).queryByRole("button", { name: `Run ${deletes}` })).toBeNull();
    expect(within(recent).getByRole("button", { name: `Run ${makes}` })).toBeTruthy();
    expect(within(saved).getByRole("button", { name: `Run ${deletes}` })).toBeTruthy();
  });

  test("the empty line lists saved lines above the recent ones", async () => {
    const { onRun } = renderComposer("", ["make test", "docker compose up -d"]);
    const saved = await screen.findByRole("region", { name: /^Saved/ });
    const recent = await screen.findByRole("region", { name: /^Recent/ });
    expect(saved.compareDocumentPosition(recent) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(saved).getByRole("heading").textContent).toMatch(/^\s*Saved\s+2\s*$/);

    await fireEvent.click(within(saved).getByRole("button", { name: "make test" }));
    expect(chipNames()).toEqual(["make, command", "test, argument"]);
    expect(onRun).not.toHaveBeenCalled();
  });

  test("the history palette lists saved lines first, and saves or removes a line", async () => {
    const { onSave, onForget } = renderComposer("", ["make test"]);
    await tap("History");
    const palette = screen.getByRole("dialog", { name: "History" });
    const saved = within(palette).getByRole("region", { name: "Saved" });
    expect(within(saved).getByRole("button", { name: "make test" })).toBeTruthy();

    await fireEvent.click(await within(palette).findByRole("button", { name: "Save docker ps" }));
    expect(onSave).toHaveBeenCalledWith("docker ps");
    await fireEvent.click(
      within(saved).getByRole("button", { name: "Remove make test from saved" }),
    );
    expect(onForget).toHaveBeenCalledWith("make test");

    await fireEvent.click(within(saved).getByRole("button", { name: "make test" }));
    expect(screen.queryByRole("dialog", { name: "History" })).toBeNull();
    expect(chipNames()).toEqual(["make, command", "test, argument"]);
  });

  test("the history palette shows a saved line once, among the saved ones", async () => {
    renderComposer("", ["git status"]);
    await tap("History");
    const palette = screen.getByRole("dialog", { name: "History" });
    await within(palette).findByRole("button", { name: "Save docker ps" });
    expect(within(palette).getAllByRole("button", { name: "git status" })).toHaveLength(1);
    const matching = within(palette).getByRole("list", { name: "Matching lines" });
    expect(within(matching).queryByRole("button", { name: "git status" })).toBeNull();
  });

  test("the history palette offers no Save for a line longer than the server keeps", async () => {
    const long = "echo " + "x".repeat(maxLineLength);
    const machine = fakeMachine();
    render(Composer, {
      props: {
        line: "",
        cwd: machine.cwd,
        home: machine.home,
        disabled: false,
        savedLines: [],
        complete: machine.complete,
        searchHistory: async () => [
          { line: long, cwd: "/", targetId: "local", ranAt: 2, exitCode: 0 },
          { line: "ls", cwd: "/", targetId: "local", ranAt: 1, exitCode: 0 },
        ],
        onRun: vi.fn(),
        onSave: vi.fn(),
        onForget: vi.fn(),
      },
    });
    await tap("History");
    const palette = screen.getByRole("dialog", { name: "History" });
    await within(palette).findByRole("button", { name: "Save ls" });
    expect(within(palette).getByRole("button", { name: long })).toBeTruthy();
    expect(within(palette).queryByRole("button", { name: `Save ${long}` })).toBeNull();
  });

  test("the history palette filters the saved lines with its search", async () => {
    renderComposer("", ["make test", "git log --oneline"]);
    await tap("History");
    const palette = screen.getByRole("dialog", { name: "History" });
    await fireEvent.input(within(palette).getByRole("searchbox", { name: "Search history" }), {
      target: { value: "git" },
    });
    const saved = within(palette).getByRole("region", { name: "Saved" });
    expect(within(saved).queryByRole("button", { name: "make test" })).toBeNull();
    expect(within(saved).getByRole("button", { name: "git log --oneline" })).toBeTruthy();
  });

  test("Run is disabled for an empty line and held back once for an unfinished one", async () => {
    const { onRun } = renderComposer();
    const run = screen.getByRole("button", { name: "Run" });
    expect((run as HTMLButtonElement).disabled).toBe(true);
    await tap("git");
    await fireEvent.click(screen.getByRole("button", { name: "Pipe" }));
    await fireEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(onRun).not.toHaveBeenCalled();
    expect(screen.getByText(/looks unfinished/)).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "Run anyway" }));
    expect(onRun).toHaveBeenCalledWith("git |");
  });

  test("a literal word goes in quoted", async () => {
    renderComposer("git commit -m ");
    await tap("Text");
    const field = screen.getByRole("textbox", { name: "Text" });
    await fireEvent.input(field, { target: { value: "fix the build" } });
    await tap("Add");
    expect(chipNames().at(-1)).toBe("'fix the build', argument");
  });

  test("the line above the menu names the folder from the home, as the header does", () => {
    renderComposer();
    expect(screen.getByText("~/src/web-shell")).toBeTruthy();
  });

  test("the filter edits a quoted word without its quotes", async () => {
    renderComposer("cat 'old files/'");
    const field = screen.getByRole("textbox", { name: "Filter or type a word" });
    expect((field as HTMLInputElement).value).toBe("old files/");
    await fireEvent.input(field, { target: { value: "old files/a b" } });
    expect((field as HTMLInputElement).value).toBe("old files/a b");
    expect(chipNames().at(-1)).toBe("'old files/a b', argument");
  });
});

describe("type mode", () => {
  test("Tab completes the common prefix, then cycles through the menu", async () => {
    renderComposer();
    await tap("Keyboard");
    const field = screen.getByRole("combobox", { name: "Command line" }) as HTMLInputElement;
    await fireEvent.input(field, { target: { value: "git ch" } });
    await fireEvent.keyDown(field, { key: "Tab" });
    await waitFor(() => expect(field.value).toBe("git che"));
    await fireEvent.keyDown(field, { key: "Tab" });
    await waitFor(() => expect(field.value).toBe("git checkout"));
    const menu = screen.getByRole("listbox", { name: "Suggestions" });
    expect(within(menu).getByRole("option", { selected: true }).textContent).toContain("checkout");
    await fireEvent.keyDown(field, { key: "Tab" });
    await waitFor(() => expect(field.value).toBe("git cherry-pick"));
  });

  test("Enter runs and Up brings the last line back", async () => {
    const { onRun } = renderComposer();
    await tap("Keyboard");
    const field = screen.getByRole("combobox", { name: "Command line" }) as HTMLInputElement;
    await fireEvent.input(field, { target: { value: "uptime" } });
    await fireEvent.keyDown(field, { key: "Enter" });
    expect(onRun).toHaveBeenCalledWith("uptime");
    await waitFor(() => expect(field.value).toBe(""));
    await fireEvent.keyDown(field, { key: "ArrowUp" });
    await waitFor(() => expect(field.value).toBe("git status"));
  });

  test("Ctrl-R opens the history palette and a pick fills the line", async () => {
    renderComposer();
    await tap("Keyboard");
    const field = screen.getByRole("combobox", { name: "Command line" }) as HTMLInputElement;
    await fireEvent.keyDown(field, { key: "r", ctrlKey: true });
    const palette = screen.getByRole("dialog", { name: "History" });
    await fireEvent.input(within(palette).getByRole("searchbox", { name: "Search history" }), {
      target: { value: "docker" },
    });
    await fireEvent.click(await within(palette).findByRole("button", { name: "docker ps" }));
    expect(screen.queryByRole("dialog", { name: "History" })).toBeNull();
    expect(field.value).toBe("docker ps");
  });

  test("the switch back keeps the line", async () => {
    renderComposer();
    await tap("Keyboard");
    const field = screen.getByRole("combobox", { name: "Command line" });
    await fireEvent.input(field, { target: { value: "ls -la" } });
    await fireEvent.click(screen.getByRole("button", { name: "Keyboard", pressed: true }));
    expect(chipNames()).toEqual(["ls, command", "-la, flag"]);
  });
});

describe("a line of several lines while typing", () => {
  const loop = "for f in a b\ndo echo $f\ndone";
  const edited = "for f in a b c\ndo echo $f\ndone";

  const ranBefore = async () => [
    { line: loop, cwd: "/", targetId: "local", exitCode: 0, ranAt: 2 },
    { line: "uptime", cwd: "/", targetId: "local", exitCode: 0, ranAt: 1 },
  ];

  const commandLine = () =>
    screen.getByRole("combobox", { name: "Command line" }) as HTMLTextAreaElement;

  const press = (key: string) => fireEvent.keyDown(commandLine(), { key });

  function paste(field: HTMLTextAreaElement, data: string) {
    field.setRangeText(data, field.selectionStart, field.selectionEnd, "end");
    const pasted = { inputType: "insertFromPaste", data, bubbles: true };
    return fireEvent(field, new InputEvent("input", pasted));
  }

  async function pickInHistory() {
    await tap("History");
    const palette = within(screen.getByRole("dialog", { name: "History" }));
    await fireEvent.click(await palette.findByRole("button", { name: loop }));
  }

  const waysIn: [string, Parameters<typeof renderComposer>, () => Promise<unknown>][] = [
    ["put there from outside", [loop], async () => {}],
    ["the older history", ["", [], { searchHistory: ranBefore }], () => press("ArrowUp")],
    [
      "the newer history",
      ["", [], { searchHistory: ranBefore }],
      async () => {
        await press("ArrowUp");
        await waitFor(() => expect(commandLine().value).not.toBe(""));
        commandLine().setSelectionRange(0, 0);
        await press("ArrowUp");
        await waitFor(() => expect(commandLine().value).toBe("uptime"));
        await press("ArrowDown");
      },
    ],
    ["the history search", ["", [], { searchHistory: ranBefore }], pickInHistory],
    ["a saved command", ["", [loop], { searchHistory: async () => [] }], pickInHistory],
  ];

  test.each(waysIn)("%s keeps its line breaks through an edit", async (_way, composer, bringIn) => {
    const { onRun } = renderComposer(...composer);
    await tap("Keyboard");
    await bringIn();
    await waitFor(() => expect(commandLine().value).toBe(loop));

    const field = commandLine();
    field.setRangeText(" c", "for f in a b".length, "for f in a b".length, "end");
    await fireEvent.input(field);
    await press("Enter");
    expect(onRun).toHaveBeenCalledWith(edited);
  });

  test("the break at the end of a pasted line is left out, those inside stay", async () => {
    const { onRun } = renderComposer();
    await tap("Keyboard");
    const field = commandLine();
    await paste(field, loop + "\n");
    expect(field.value).toBe(loop);
    await press("Enter");
    expect(onRun).toHaveBeenCalledWith(loop);
  });

  test("a pasted break leaves out no break that was there before it", async () => {
    renderComposer("echo one\necho two");
    await tap("Keyboard");
    commandLine().setSelectionRange("echo one\n".length, "echo one\n".length);
    await paste(commandLine(), "\n");
    expect(commandLine().value).toBe("echo one\necho two");
  });

  test("the field shows a row for each line, up to five", async () => {
    const { rerender } = renderComposer("uptime");
    await tap("Keyboard");
    expect(commandLine().rows).toBe(1);
    await rerender({ line: loop });
    expect(commandLine().rows).toBe(3);
    await rerender({ line: "true\n".repeat(9) });
    expect(commandLine().rows).toBe(5);
  });
});

describe("another line in place of the whole one", () => {
  const recent = async () => [
    { line: "uptime", cwd: "/", targetId: "local", exitCode: 0, ranAt: 1 },
  ];

  const pickUptime = async () => {
    await tap("History");
    const palette = within(screen.getByRole("dialog", { name: "History" }));
    await fireEvent.click(await palette.findByRole("button", { name: "uptime" }));
  };

  test("a history pick drops the text being written", async () => {
    const { onRun } = renderComposer("git commit -m ", [], { searchHistory: recent });
    await tap("Text");
    await fireEvent.input(screen.getByRole("textbox", { name: "Text" }), {
      target: { value: "Fix the typo" },
    });
    await pickUptime();
    expect(screen.queryByRole("textbox", { name: "Text" })).toBeNull();
    await tap("Run");
    expect(onRun).toHaveBeenCalledWith("uptime");
  });

  test.each(["uptime", "cp draft copies/"])(
    "%s put there drops the text being written",
    async (line) => {
      const { component, onRun } = renderComposer("cp draft copies/");
      await tap("Text");
      await fireEvent.input(screen.getByRole("textbox", { name: "Text" }), {
        target: { value: "Fix the typo" },
      });
      component.replaceLine(line);
      await waitFor(() => expect(screen.queryByRole("textbox", { name: "Text" })).toBeNull());
      await tap("Run");
      expect(onRun).toHaveBeenCalledWith(line);
    },
  );

  test.each(["uptime", "cp draft copies/"])(
    "%s put there drops the open edit of a chip",
    async (line) => {
      const { component, onRun } = renderComposer("cp draft copies/");
      await tap("draft, argument");
      await tap("Edit");
      await fireEvent.input(screen.getByRole("textbox", { name: "New text" }), {
        target: { value: "final" },
      });
      component.replaceLine(line);
      await waitFor(() => expect(screen.queryByRole("textbox", { name: "New text" })).toBeNull());
      await tap("Run");
      expect(onRun).toHaveBeenCalledWith(line);
    },
  );
});

describe("an edit left open", () => {
  async function writeText(line: string) {
    const rendered = renderComposer(line);
    await tap("Text");
    await fireEvent.input(screen.getByRole("textbox", { name: "Text" }), {
      target: { value: "Fix the typo" },
    });
    return rendered;
  }

  const textField = () => screen.queryByRole("textbox", { name: "Text" });

  test("Run takes the text being written with it", async () => {
    const { onRun } = await writeText("git commit -m ");
    await tap("Run");
    expect(onRun).toHaveBeenCalledWith("git commit -m 'Fix the typo'");
    expect(textField()).toBeNull();
  });

  test("Run takes the new text of a chip with it", async () => {
    const { onRun } = renderComposer("cp draft copies/");
    await tap("draft, argument");
    await tap("Edit");
    await fireEvent.input(screen.getByRole("textbox", { name: "New text" }), {
      target: { value: "final" },
    });
    await tap("Run");
    expect(onRun).toHaveBeenCalledWith("cp final copies/");
  });

  test("Run takes a text that was emptied as an empty argument", async () => {
    const { onRun } = renderComposer("echo old");
    await tap("Text");
    await fireEvent.input(textField()!, { target: { value: "" } });
    await tap("Run");
    expect(onRun).toHaveBeenCalledWith("echo ''");
  });

  test("Clear line drops the text being written on an empty line", async () => {
    await writeText("");
    const clear = screen.getByRole("button", { name: "Clear line" }) as HTMLButtonElement;
    expect(clear.disabled).toBe(false);
    await fireEvent.click(clear);
    expect(textField()).toBeNull();
  });

  test("Clear line drops the text being written", async () => {
    await writeText("git commit -m ");
    await tap("Clear line");
    expect(textField()).toBeNull();
  });

  test("Run in the folded composer shows the line with the text before it runs", async () => {
    const { onRun } = await writeText("git commit -m ");
    await tap("Hide the suggestions");
    await tap("Run");
    expect(onRun).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent?.trim()).toBe(
      "The text you were writing is in the line now. Tap Run again to run it.",
    );
    const line = "git commit -m 'Fix the typo'";
    expect(screen.getByRole("button", { name: "Write a command" }).textContent).toContain(line);
    await tap("Run");
    expect(onRun).toHaveBeenCalledWith(line);
  });

  test("an operator comes after the text being written", async () => {
    const { onRun } = await writeText("git commit -m ");
    await tap("And then");
    expect(textField()).toBeNull();
    expect(chipNames().slice(-2)).toEqual(["'Fix the typo', argument", "&&, operator"]);
    expect(onRun).not.toHaveBeenCalled();
  });
});

describe("a word of several lines while tapping", () => {
  test("a line break saved as it was still ends its command", async () => {
    const { onRun } = renderComposer("echo one\necho two");
    await fireEvent.click(screen.getByRole("button", { name: /, operator$/ }));
    await tap("Edit");
    await tap("Save");
    await tap("Run");
    expect(onRun).toHaveBeenCalledWith("echo one\necho two");
  });

  test("keeps its line breaks through an edit of its chip", async () => {
    const { onRun } = renderComposer("echo 'one\ntwo' ");
    await fireEvent.click(screen.getAllByRole("button", { name: /^'one\s+two', argument$/ })[0]!);
    await tap("Edit");
    const field = screen.getByRole("textbox", { name: "New text" }) as HTMLTextAreaElement;
    field.setRangeText("!", "'one".length, "'one".length, "end");
    await fireEvent.input(field);
    await fireEvent.keyDown(field, { key: "Enter" });
    await tap("Run");
    expect(onRun).toHaveBeenCalledWith("echo 'one!\ntwo'");
  });

  test("a line break pasted between words does not split the command", async () => {
    const { onRun } = renderComposer("cp draft copies/");
    await tap("draft, argument");
    await tap("Edit");
    await fireEvent.input(screen.getByRole("textbox", { name: "New text" }), {
      target: { value: "\nfi\nnal" },
    });
    await tap("Run");
    expect(onRun).toHaveBeenCalledWith("cp final copies/");
  });

  test("shows its last row in the filter while its quote is open", async () => {
    const { onRun } = renderComposer("echo 'one\ntw");
    const filter = screen.getByRole("textbox", {
      name: "Filter or type a word",
    }) as HTMLInputElement;
    expect(filter.value).toBe("tw");
    await fireEvent.input(filter, { target: { value: "two" } });
    expect(filter.value).toBe("two");
    await tap("Text");
    const field = screen.getByRole("textbox", { name: "Text" }) as HTMLTextAreaElement;
    expect(field.value).toBe("one\ntwo");
    field.setRangeText("!", field.value.length, field.value.length, "end");
    await fireEvent.input(field);
    await fireEvent.keyDown(field, { key: "Enter" });
    await tap("Run");
    expect(onRun).toHaveBeenCalledWith("echo $'one\\ntwo!'");
  });

  test.each(["echo 'one\ntwo'", 'echo "$HOME\ntwo"'])(
    "%j is left alone by the filter, which starts the next word",
    async (line) => {
      const { onRun } = renderComposer(line);
      const filter = screen.getByRole("textbox", {
        name: "Filter or type a word",
      }) as HTMLInputElement;
      expect(filter.value).toBe("");
      await fireEvent.input(filter, { target: { value: "x" } });
      expect(filter.value).toBe("x");
      await tap("Run");
      expect(onRun).toHaveBeenCalledWith(`${line} x`);
    },
  );
});

describe("the folded composer", () => {
  test("the hide button folds it to the line and Run", async () => {
    const { onRun } = renderComposer("git status");
    await tap("Hide the suggestions");
    expect(screen.queryByRole("region", { name: "Suggestions" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Pipe" })).toBeNull();
    expect(screen.getByText("git status")).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(onRun).toHaveBeenCalledWith("git status");
  });

  test("a tap on the folded line brings the suggestions back", async () => {
    renderComposer("git status");
    await tap("Hide the suggestions");
    await tap("Write a command");
    expect(screen.getByRole("region", { name: "Suggestions" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Hide the suggestions" })).toBeTruthy();
  });

  test("an empty folded line asks for a tap and cannot run", async () => {
    renderComposer();
    await tap("Hide the suggestions");
    expect(screen.getByText("Tap to write a command")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Run" }) as HTMLButtonElement).disabled).toBe(true);
  });

  test("it starts folded when the page says so", () => {
    renderComposer("git status", [], { folded: true });
    expect(screen.getByRole("button", { name: "Write a command" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Suggestions" })).toBeNull();
  });

  test("a text being written is still there after a fold", async () => {
    renderComposer("git commit -m ");
    await fireEvent.click(await screen.findByRole("button", { name: "Text" }));
    await fireEvent.input(screen.getByRole("textbox", { name: "Text" }), {
      target: { value: "Fix the typo" },
    });
    await tap("Hide the suggestions");
    await tap("Write a command");
    const text = screen.getByRole("textbox", { name: "Text" }) as HTMLInputElement;
    expect(text.value).toBe("Fix the typo");
  });

  test("the focus goes to the button that undoes the last one", async () => {
    renderComposer("git status");
    await tap("Hide the suggestions");
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Write a command" })),
    );
    await tap("Write a command");
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Hide the suggestions" }),
      ),
    );
  });

  test("a line of several lines folds to one row that shows where they end", () => {
    renderComposer("cd /srv\nls", [], { folded: true });
    expect(screen.getByText("cd /srv↵ls")).toBeTruthy();
  });

  test("the typing composer has nothing to hide", async () => {
    renderComposer();
    await tap("Keyboard");
    expect(screen.queryByRole("button", { name: "Hide the suggestions" })).toBeNull();
  });
});

describe("a file added while a chip is edited", () => {
  async function editDraftChip(text: string) {
    const { component, onRun } = renderComposer("cp draft copies/ ");
    await tap("draft, argument");
    await tap("Edit");
    const field = screen.getByRole("textbox", { name: "New text" });
    await fireEvent.input(field, { target: { value: text } });
    component.addWord("new.txt");
    await tap("Run");
    return onRun;
  }

  test("the new text goes in with it", async () => {
    expect(await editDraftChip("final")).toHaveBeenCalledWith("cp final copies/ new.txt");
  });

  test("a chip left as it was keeps its escaped space", async () => {
    const { component, onRun } = renderComposer("touch a\\  b ");
    await tap("a\\ , argument");
    await tap("Edit");
    component.addWord("new.txt");
    await tap("Run");
    expect(onRun).toHaveBeenCalledWith("touch a\\  b new.txt");
  });

  test("an emptied field leaves the chip as it was", async () => {
    expect(await editDraftChip("")).toHaveBeenCalledWith("cp draft copies/ new.txt");
  });
});

describe("another folder", () => {
  function renderIn(cwd: string, line: string) {
    let folder = cwd;
    const complete = vi.fn(async ({ cursor }: CompletionRequest): Promise<CompletionResult> => ({
      replaceStart: cursor,
      replaceEnd: cursor,
      candidates: [candidateNamed(`in${folder}`)],
      truncated: false,
    }));
    const props = { cwd, line, session: "s1", complete };
    const { rerender } = renderComposer(line, [], props);
    const moveTo = (next: string) => {
      folder = next;
      return rerender({ cwd: next });
    };
    return { complete, moveTo };
  }

  const candidateNamed = (label: string) => ({
    insertText: label,
    label,
    kind: "file" as const,
    source: "files" as const,
    appendSpace: true,
  });

  test("the suggestions for the same line are asked again", async () => {
    const { moveTo } = renderIn("/srv", "ls ");
    await screen.findByRole("button", { name: "in/srv" });
    await moveTo("/etc");
    expect(screen.queryByRole("button", { name: "in/srv" })).toBeNull();
    expect(await screen.findByRole("button", { name: "in/etc" })).toBeTruthy();
  });

  test("the words offered instead of a selected chip are asked again", async () => {
    const { moveTo } = renderIn("/srv", "ls old");
    await tap("old, argument");
    const instead = within(await screen.findByRole("region", { name: "old, argument" }));
    await instead.findByRole("button", { name: "in/srv" });
    await moveTo("/etc");
    expect(instead.queryByRole("button", { name: "in/srv" })).toBeNull();
    expect(await instead.findByRole("button", { name: "in/etc" })).toBeTruthy();
  });

  test("the same folder is not asked twice", async () => {
    const { complete, moveTo } = renderIn("/srv", "ls ");
    await screen.findByRole("button", { name: "in/srv" });
    const asked = complete.mock.calls.length;
    await moveTo("/srv");
    expect(complete).toHaveBeenCalledTimes(asked);
  });
});

describe("the swipe keys", () => {
  const panel = () => screen.getByRole("region", { name: "Suggestions" });
  const filterField = () => screen.getByRole("textbox", { name: "Filter or type a word" });

  test("the button swaps the list for the keys and back, and its name with it", async () => {
    renderComposer("git ");
    await screen.findByRole("heading", { name: /^Subcommands/ });
    expect(filterField().getAttribute("inputmode")).toBeNull();

    await tap("Show the swipe keys");
    expect(panel().dataset.body).toBe("keys");
    expect(screen.queryByRole("heading", { name: /^Subcommands/ })).toBeNull();
    expect(filterField().getAttribute("inputmode")).toBe("none");
    expect(screen.queryByRole("button", { name: "Show the swipe keys" })).toBeNull();

    const back = screen.getByRole("button", { name: "Show the list" });
    expect(back.getAttribute("aria-pressed")).toBe("true");
    await fireEvent.click(back);
    expect(panel().dataset.body).toBe("list");
    expect(screen.getByRole("heading", { name: /^Subcommands/ })).toBeTruthy();
  });

  test("open at once when the panel body says so, and a tap on a word adds it", async () => {
    renderComposer("", [], { panelBody: "keys" });
    expect(panel().dataset.body).toBe("keys");
    await tap("git");
    await tap("commit");
    expect(chipNames()).toEqual(["git, command", "commit, subcommand"]);
  });

  test("each change of the panel body is told, the first one is not", async () => {
    const onPanelBody = vi.fn();
    renderComposer("", [], { panelBody: "keys", onPanelBody });
    expect(onPanelBody).not.toHaveBeenCalled();
    await tap("Show the list");
    await tap("Show the swipe keys");
    expect(onPanelBody.mock.calls).toEqual([["list"], ["keys"]]);
  });

  test("give way to the list while a text is written", async () => {
    renderComposer("", [], { panelBody: "keys" });
    await tap("Text");
    expect(panel().dataset.body).toBe("list");
    expect(screen.queryByRole("button", { name: "Show the list" })).toBeNull();
    await tap("Cancel");
    expect(panel().dataset.body).toBe("keys");
  });

  test("a low screen shows the list whatever was chosen", () => {
    onScreen("(pointer: coarse)");
    const onPanelBody = vi.fn();
    renderComposer("", [], { panelBody: "keys", onPanelBody });
    expect(panel().dataset.body).toBe("list");
    expect(screen.queryByRole("button", { name: /^Show the/ })).toBeNull();
    expect(filterField().getAttribute("inputmode")).toBeNull();
    expect(onPanelBody).not.toHaveBeenCalled();
  });
});

describe("the starting mode", () => {
  test("a touch screen starts tapping with the keyboard closed", () => {
    renderComposer();
    expect(screen.queryByRole("combobox", { name: "Command line" })).toBeNull();
    expect(screen.getByRole("region", { name: "Suggestions" })).toBeTruthy();
  });

  test("a mouse and keyboard start typing", () => {
    onDevice("(pointer: fine)", "(any-pointer: fine)");
    renderComposer();
    expect(screen.getByRole("combobox", { name: "Command line" })).toBeTruthy();
  });
});
