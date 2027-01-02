import "@testing-library/svelte/vitest";
import { fireEvent, render, screen, within } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { file, folder } from "./fake-disk.svelte";
import { FilesOnAFakeDisk } from "./files-on-a-fake-disk";
import FilesView from "./FilesView.svelte";

const app = "/home/dev/app";
const docs = "/home/dev/docs";

let on: FilesOnAFakeDisk;

beforeEach(async () => {
  vi.useFakeTimers();
  on = new FilesOnAFakeDisk();
  const { disk } = on.shell;
  disk.holds(app, [folder("build"), file("notes.txt"), file("todo.txt"), file("run.sh")]);
  disk.holds(docs, []);
  await on.install();
  on.manage({ show: "thisFolder", targetId: "local", path: app });
  await settle();
  render(FilesView, { editor: on.editor, buffer: on.buffer });
});

afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

async function settle(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
}

async function tap(name: string | RegExp): Promise<void> {
  await fireEvent.click(screen.getByRole("button", { name }));
  await settle();
}

async function mark(...names: string[]): Promise<void> {
  for (const name of names)
    await fireEvent.click(screen.getByRole("checkbox", { name: `Mark ${name}` }));
}

function bar(name: string): string[] {
  return within(screen.getByRole("toolbar", { name }))
    .getAllByRole<HTMLButtonElement>("button")
    .map(({ textContent, disabled }) => `${textContent!.trim()}${disabled ? " (off)" : ""}`);
}

describe("the bar", () => {
  it("is the list's until something is marked", () => {
    expect(bar("The list")).toEqual(["Filter", "Places", "Hidden"]);
    expect(screen.getByRole("button", { name: "New folder" })).toBeTruthy();
  });

  it("is the marked entries' then, and renames only one", async () => {
    await mark("notes.txt");
    expect(bar("The marked entries")).toEqual(["Move", "Copy", "Rename", "Delete…"]);
    await mark("todo.txt");
    expect(bar("The marked entries")).toEqual(["Move", "Copy", "Rename (off)", "Delete…"]);
    expect(screen.getByText("2 marked")).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Folder" })).toBeNull();
  });

  it("says where they go while they are carried", async () => {
    await mark("notes.txt");
    await tap("Copy");
    expect(bar("Where they go")).toEqual(["Cancel", "Places", "Copy here (off)"]);
    expect(screen.getByText("Copying notes.txt from ~/app")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("It is in this folder already.");
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
});

describe("a row", () => {
  it("shows its mark", async () => {
    await mark("notes.txt");
    const check = (name: string) =>
      screen.getByRole("checkbox", { name: `Mark ${name}` }).getAttribute("aria-checked");
    expect([check("notes.txt"), check("todo.txt")]).toEqual(["true", "false"]);
  });

  it("has a lock that says why, where a shell is in the folder", async () => {
    on.shell.sessions = [{ ...on.shell.sessions[0]!, cwd: `${app}/build` }];
    await settle();
    await tap("Why build cannot be changed");
    expect(screen.getByRole("status").textContent).toBe(
      "A shell is in this folder. Leave it with cd first.",
    );
  });

  it("is drawn for each of two names that read the same", async () => {
    on.shell.disk.holds(app, [file("caf\ufffd"), file("caf\ufffd")]);
    await on.files.refresh();
    await settle();
    expect(screen.getAllByRole("button", { name: "caf\ufffd, file" })).toHaveLength(2);
  });

  it("has its check once a shell of the machine is in use, when none was", async () => {
    on.shell.sessions = [
      ...on.shell.sessions,
      { ...on.shell.sessions[0]!, id: "s7", createdAt: 7 },
    ];
    on.shell.sessionId = undefined;
    await settle();
    expect(on.shell.sessionId).toBe("s7");
    expect(screen.getAllByRole("checkbox")).toHaveLength(4);
  });

  it("has no check without a shell, and Start shell in place of New folder", async () => {
    on.shell.sessions = [];
    on.shell.sessionId = undefined;
    await settle();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "New folder" })).toBeNull();
    await tap("Start shell");
    expect(screen.getAllByRole("checkbox")).toHaveLength(4);
  });
});

describe("the endings", () => {
  it("lie under the list while Filter is on, and are held while something is marked", async () => {
    expect(screen.queryByRole("group", { name: "Files ending in" })).toBeNull();
    await tap("Filter");
    expect(document.activeElement).toBe(screen.getByRole("searchbox"));
    const chip = () =>
      screen.getByRole<HTMLButtonElement>("button", { name: /^\.txt/, hidden: true });
    expect(chip().disabled).toBe(false);
    await mark("notes.txt");
    expect(chip().disabled).toBe(true);
  });
});

describe("the question before several entries are deleted", () => {
  it("names them and what goes, and its red button waits for the count", async () => {
    await mark("build", "notes.txt", "run.sh");
    await tap("Delete…");
    const panel = screen.getByRole("group", { name: "Delete 3 entries?" });
    expect(panel.textContent).toContain("in ~/app");
    expect(within(panel).getAllByRole("listitem")).toHaveLength(3);
    expect(panel.textContent).toContain("Counting what is in them…");
    expect(panel.textContent).toContain("There is no undo.");
    const red = within(panel).getByRole<HTMLButtonElement>("button", { name: "Delete 3 entries" });
    expect(red.disabled).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(red.disabled).toBe(false);
    await tap("Keep them");
    expect(on.files.marks).toHaveLength(3);
    expect(on.shell.lines).toEqual([]);
  });
});

describe("a slow change", () => {
  it("leaves Show it in reach once its panel is closed", async () => {
    await mark("notes.txt");
    await tap("Move");
    void on.files.explorer.show(docs);
    await settle();
    await tap("Move here");
    await vi.advanceTimersByTimeAsync(2000);
    await tap("Close");
    expect(screen.getByRole("status").textContent).toBe("Still moving notes.txt.");
    expect(screen.getByRole("button", { name: "Show it" }).closest("[inert]")).toBeNull();
    expect(screen.queryByText("Filter")?.closest("[inert]")).not.toBeNull();
  });
});

describe("the report", () => {
  it("names what stayed and gives a way to its block", async () => {
    await mark("notes.txt", "todo.txt");
    await tap("Move");
    void on.files.explorer.show(docs);
    await settle();
    await tap("Move here");
    on.shell.disk.move("notes.txt", app, docs);
    on.shell.exits(1);
    await settle();
    const panel = screen.getByRole("group", { name: "Moved 1 of 2." });
    expect(panel.textContent).toContain("todo.txt is still in ~/app.");
    expect(panel.textContent).toContain("The shell says why.");
    expect(within(panel).getByRole("button", { name: "Show it" })).toBeTruthy();
    await tap("Close");
    expect(screen.getByRole("checkbox", { name: "Mark todo.txt" }).ariaChecked).toBe("true");
  });
});
