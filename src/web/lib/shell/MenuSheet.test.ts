import { cleanup, fireEvent, render, screen, within } from "@testing-library/svelte";
import { tick } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nameAsWords } from "../lisp/shown-name";
import { FakeEditor } from "../screen/fake-editor.svelte";
import MenuSheet from "./MenuSheet.svelte";

let editor: FakeEditor;
let onClose: () => void;
let menu: ReturnType<typeof render<typeof MenuSheet>>;

beforeEach(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
  editor = new FakeEditor();
  editor.globalMap.bind("C-x C-f", "open-file");
  editor.globalMap.bind("M-x", "run-command");
  onClose = vi.fn();
  menu = render(MenuSheet, { editor, open: true, offersNewVersion: false, onClose });
});

afterEach(cleanup);

function rows() {
  return within(screen.getByRole("dialog", { name: "Menu" })).getAllByRole("button");
}

function wordsOf(element: Element): string | undefined {
  return element.textContent?.replace(/\s+/g, " ").trim();
}

describe("MenuSheet", () => {
  it("shows each row with its command's key", () => {
    expect(rows().map(wordsOf)).toEqual([
      "Run command M-x",
      "Open file C-x C-f",
      "Open folder",
      "Manage files",
      "Start shell",
      "Show buffers",
      "Close buffer",
      "Show keys",
      "Show messages",
      "Open init file",
      "Show machines and settings",
      "Log out",
    ]);
  });

  it("every row reads the name of its command as words", async () => {
    await menu.rerender({ offersNewVersion: true });
    expect(rows().map((row) => row.dataset.command)).toEqual([
      "reload-app",
      "run-command",
      "open-file",
      "open-folder",
      "manage-files",
      "start-shell",
      "show-buffers",
      "close-buffer",
      "show-keys",
      "show-messages",
      "open-init-file",
      "show-machines-and-settings",
      "log-out",
    ]);
    for (const row of rows())
      expect(row.querySelector("span")?.textContent).toBe(nameAsWords(row.dataset.command!));
  });

  it("describes a row by its key and keeps the key out of its name", () => {
    const row = screen.getByRole("button", { name: "Open file" });
    const description = document.getElementById(row.getAttribute("aria-describedby")!);
    expect(description?.textContent).toBe("C-x C-f");
    const keyless = screen.getByRole("button", { name: "Log out" });
    expect(keyless.hasAttribute("aria-describedby")).toBe(false);
  });

  it.each([
    ["Run command", "run-command"],
    ["Open file", "open-file"],
    ["Open folder", "open-folder"],
    ["Manage files", "manage-files"],
    ["Start shell", "start-shell"],
    ["Show buffers", "show-buffers"],
    ["Close buffer", "close-buffer"],
    ["Show keys", "show-keys"],
    ["Show messages", "show-messages"],
    ["Open init file", "open-init-file"],
    ["Show machines and settings", "show-machines-and-settings"],
    ["Log out", "log-out"],
  ])("%s closes the menu and runs %s", async (label, command) => {
    await fireEvent.click(screen.getByRole("button", { name: label }));
    await tick();
    expect(onClose).toHaveBeenCalledOnce();
    expect(editor.commandsRun).toEqual([{ name: command, args: [], startedBy: "menu" }]);
  });

  it("offers a new version as the first row and reloads the app", async () => {
    expect(screen.queryByRole("button", { name: "Reload app" })).toBeNull();
    await menu.rerender({ offersNewVersion: true });
    expect(wordsOf(rows()[0]!)).toBe("Reload app");
    await fireEvent.click(rows()[0]!);
    await tick();
    expect(onClose).toHaveBeenCalledOnce();
    expect(editor.commandNames).toEqual(["reload-app"]);
  });

  it("closes on a tap outside and not on one between its rows", async () => {
    const dialog = screen.getByRole("dialog", { name: "Menu" });
    await fireEvent.click(rows()[0]!.parentElement!);
    expect(onClose).not.toHaveBeenCalled();
    await fireEvent.click(dialog);
    expect(onClose).toHaveBeenCalledOnce();
  });
});
