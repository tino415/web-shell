import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { maxLineLength } from "../../../shared/line-limit";
import { fakeMachine } from "../../demo/fake-machine";
import Composer from "./Composer.svelte";

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

beforeEach(() => onDevice("(pointer: coarse)"));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function onDevice(...matching: string[]) {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: matching.includes(query) }));
}

function renderComposer(line = "", savedLines: string[] = []) {
  const machine = fakeMachine();
  const onRun = vi.fn<(line: string) => void>();
  const onSave = vi.fn<(line: string) => void>();
  const onForget = vi.fn<(line: string) => void>();
  render(Composer, {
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
    },
  });
  return { onRun, onSave, onForget };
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
