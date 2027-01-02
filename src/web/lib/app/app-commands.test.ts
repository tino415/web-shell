import { beforeEach, describe, expect, it, vi } from "vitest";
import { startEditor, type Editor } from "../kernel";
import { defineAppCommands } from "./app-commands";

const reload = vi.fn();
const reconnect = vi.fn();
let editor: Editor;

beforeEach(async () => {
  vi.clearAllMocks();
  editor = await startEditor({}, []);
  defineAppCommands(editor, { buildId: "abc1234", reload, reconnect });
});

describe("the commands of the app", () => {
  it("name the build the page runs", async () => {
    await editor.runCommand("show-version");
    expect(editor.echo).toBe("web-shell build abc1234");
    expect(editor.lisp.variable("web-shell-build")).toBe("abc1234");
  });

  it("reload the page and reconnect", async () => {
    await editor.runCommand("reload-app");
    expect(reload).toHaveBeenCalledOnce();
    expect(reconnect).not.toHaveBeenCalled();
    await editor.runCommand("reconnect");
    expect(reconnect).toHaveBeenCalledOnce();
  });

  it("do not reload the page while a source loads", async () => {
    await editor.load("(reload-app)", "init.lisp");
    expect(reload).not.toHaveBeenCalled();
    expect(editor.echo).toBe(
      "init.lisp:1: Reload waits until the init file has loaded. Quit stops it.",
    );
  });

  it("are listed under App", () => {
    const listed = editor.lisp.describeFunctions().filter(({ category }) => category === "App");
    expect(listed.map(({ name }) => name).toSorted()).toEqual([
      "reconnect",
      "reload-app",
      "show-version",
    ]);
  });
});
