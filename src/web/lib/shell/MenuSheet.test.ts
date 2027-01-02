import { cleanup, fireEvent, render, screen, within } from "@testing-library/svelte";
import { tick } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
  editor.globalMap.bind("C-x C-f", "find-file");
  editor.globalMap.bind("M-x", "execute-extended-command");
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
      "Run a command M-x",
      "Open a file C-x C-f",
      "Open a folder",
      "Manage files",
      "New shell",
      "Buffers",
      "Close this buffer",
      "Keys",
      "Messages",
      "Init file",
      "Machines and settings",
      "Log out",
    ]);
  });

  it("describes a row by its key and keeps the key out of its name", () => {
    const row = screen.getByRole("button", { name: "Open a file" });
    const description = document.getElementById(row.getAttribute("aria-describedby")!);
    expect(description?.textContent).toBe("C-x C-f");
    const keyless = screen.getByRole("button", { name: "Log out" });
    expect(keyless.hasAttribute("aria-describedby")).toBe(false);
  });

  it.each([
    ["Run a command", "execute-extended-command"],
    ["Open a file", "find-file"],
    ["Open a folder", "open-directory"],
    ["Manage files", "manage-files"],
    ["New shell", "shell"],
    ["Buffers", "list-buffers"],
    ["Close this buffer", "kill-buffer"],
    ["Keys", "describe-bindings"],
    ["Messages", "view-messages"],
    ["Init file", "edit-init-file"],
    ["Machines and settings", "machines-and-settings"],
    ["Log out", "log-out"],
  ])("%s closes the menu and runs %s", async (label, command) => {
    await fireEvent.click(screen.getByRole("button", { name: label }));
    await tick();
    expect(onClose).toHaveBeenCalledOnce();
    expect(editor.commandsRun).toEqual([{ name: command, args: [], startedBy: "menu" }]);
  });

  it("offers a new version as the first row and reloads the app", async () => {
    expect(screen.queryByRole("button", { name: "Reload to the new version" })).toBeNull();
    await menu.rerender({ offersNewVersion: true });
    expect(wordsOf(rows()[0]!)).toBe("Reload to the new version");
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
