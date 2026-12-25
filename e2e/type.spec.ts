import type { Page } from "@playwright/test";
import { composer, expect, output, runLine, screenshot, status, test } from "./support";

test.describe("type mode against the machine's own completions", () => {
  test.skip(({ isMobile }) => isMobile, "type mode is the desktop's");

  test("Tab completes git sta to git status and Enter runs it", async ({ shell }) => {
    await runLine(shell, 'cd "$(mktemp -d)" && git init -q');
    const line = commandLine(shell);
    await line.pressSequentially("git sta");
    await expect(suggestion(shell, "status", "subcommand")).toBeVisible();
    await screenshot(shell, "type-git-sta");

    while ((await line.inputValue()) !== "git status") await line.press("Tab");
    await line.press("Enter");
    const ran = shell.getByRole("article", { name: "git status", exact: true });
    await expect(status(ran).getByLabel("exit 0")).toBeVisible();
    await expect(output(ran)).toContainText("No commits yet");
  });

  test("a single candidate completes with its space at the first Tab", async ({ shell }) => {
    await runLine(shell, 'cd "$(mktemp -d)" && git init -q');
    const line = commandLine(shell);
    await line.pressSequentially("git stat");
    await line.press("Tab");
    await expect(line).toHaveValue("git status ");
  });

  test("a variable name is offered after a dollar", async ({ shell }) => {
    const line = commandLine(shell);
    await line.pressSequentially("echo $HO");
    await expect(suggestion(shell, "HOME", "variable")).toBeVisible();
    await screenshot(shell, "type-variable");

    await line.press("Tab");
    await expect(line).toHaveValue("echo $HOME");
    await line.press("Enter");
    const ran = shell.getByRole("article", { name: "echo $HOME", exact: true });
    await expect(output(ran)).toHaveText(/^\s*\/\S*\s*$/);
  });

  test("a line of several lines keeps its breaks from the history and from its block", async ({
    shell,
  }) => {
    const line = commandLine(shell);
    const loop = "for f in a b\ndo echo $f\ndone";
    await line.fill(loop);
    await line.press("Enter");
    const ran = shell.getByRole("article", { name: "for f in a b do echo $f done", exact: true });
    await expect(output(ran)).toHaveText(/^\s*a\s*b\s*$/);
    await expect(line).toHaveValue("");

    await line.press("ArrowUp");
    await expect(line).toHaveValue(loop);
    await line.press("ArrowUp");
    await line.press("End");
    await line.pressSequentially("!");
    await expect(line).toHaveValue("for f in a b\ndo echo $f!\ndone");
    await line.press("Backspace");
    await screenshot(shell, "type-several-lines");
    await line.fill("");
    await ran.getByRole("button", { name: "Block actions" }).click();
    await ran.getByRole("menuitem", { name: "Edit in the composer" }).click();
    await expect(line).toHaveValue(loop);

    await line.focus();
    await line.press("End");
    await line.pressSequentially(" | tr a-z A-Z");
    await line.press("Enter");
    const edited = shell.getByRole("article", {
      name: "for f in a b do echo $f done | tr a-z A-Z",
      exact: true,
    });
    await expect(output(edited)).toHaveText(/^\s*A\s*B\s*$/);
  });

  test("a real paste leaves out only the break at its own end", async ({ shell }) => {
    const line = commandLine(shell);
    await line.fill("echo one\necho two");
    const paste = async (text: string) => {
      await shell.evaluate((copied) => navigator.clipboard.writeText(copied), text);
      await line.press("ControlOrMeta+v");
    };
    await line.press("Home");
    await paste("\n");
    await expect(line).toHaveValue("echo one\necho two");
    await paste("true\nfalse;\n");
    await expect(line).toHaveValue("echo one\ntrue\nfalse;echo two");
  });

  test("Escape closes the history while typing and while tapping", async ({ shell }) => {
    const palette = shell.getByRole("dialog", { name: "History" });
    await commandLine(shell).press("Control+r");
    await expect(palette).toBeVisible();
    await shell.keyboard.press("Escape");
    await expect(palette).toBeHidden();
    await expect(commandLine(shell)).toBeFocused();

    await composer(shell).getByRole("button", { name: "Keyboard", pressed: true }).click();
    await composer(shell).getByRole("button", { name: "History" }).click();
    await expect(palette).toBeVisible();
    await shell.keyboard.press("Escape");
    await expect(palette).toBeHidden();
  });
});

function commandLine(page: Page) {
  return composer(page).getByRole("combobox", { name: "Command line" });
}

function suggestion(page: Page, label: string, kind: string) {
  return composer(page)
    .getByRole("listbox", { name: "Suggestions" })
    .getByRole("option", { name: new RegExp(`^${label}( .+)? ${kind}$`) });
}
