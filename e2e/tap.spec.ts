import type { Locator, Page } from "@playwright/test";
import { composer, expect, output, runLine, screenshot, status, test } from "./support";

test.describe("tap mode against the machine's own completions", () => {
  test.skip(({ isMobile }) => !isMobile, "tap mode is the phone's");

  test("git status from the commands, then its subcommands", async ({ shell }) => {
    await prepare(shell, 'cd "$(mktemp -d)" && git init -q');
    await expect(group(shell, "Commands")).toBeVisible();
    await screenshot(shell, "tap-empty-line");

    await filterField(shell).fill("git");
    await screenshot(shell, "tap-filter-git");
    await candidate(shell, "git").click();
    await expect(chip(shell, "git")).toBeVisible();
    await expect(group(shell, "Subcommands")).toBeVisible();
    await screenshot(shell, "tap-git-subcommands");

    await moreOf(shell, "subcommands").click();
    await candidate(shell, "status").click();
    await expect(chip(shell, "status")).toBeVisible();
    const ran = await runByTap(shell, "git status");
    await expect(output(ran)).toContainText("No commits yet");
    await screenshot(shell, "tap-git-status-ran");
  });

  test("all the commands, then a letter, start again from the top of the list", async ({
    shell,
  }) => {
    await prepare(shell, "true");
    const commands = candidates(shell, "Commands");
    const shownBefore = await commands.count();
    await moreOf(shell, "commands").click();
    await expect(commands.nth(shownBefore).getByRole("button")).toBeFocused();
    await commands.last().scrollIntoViewIfNeeded();
    await screenshot(shell, "tap-all-commands");

    await filterField(shell).fill("g");
    await expect(commands.first().getByRole("button")).toHaveAccessibleName(/^g/);
    await expect(commands.first()).toBeInViewport();
    await expect(moreOf(shell, "commands")).toHaveCount(0);
  });

  test("git checkout offers the repository's branches", async ({ shell }) => {
    await prepare(shell, `cd "$(mktemp -d)" && ${gitWithOneCommit} && git branch feature`);
    await pickCommand(shell, "git");
    await candidate(shell, "checkout").click();
    await expect(candidate(shell, "feature")).toBeVisible();
    await expect(candidate(shell, "main")).toBeVisible();
    await screenshot(shell, "tap-git-checkout-branches");

    await candidate(shell, "feature").click();
    const ran = await runByTap(shell, "git checkout feature");
    await expect(output(ran)).toContainText("Switched to branch 'feature'");
  });

  test("a path is built by taps, directory by directory", async ({ shell }) => {
    await prepare(shell, 'cd "$(mktemp -d)" && mkdir src && touch src/main.c src/util.c top.txt');
    await pickCommand(shell, "ls");
    await expect(group(shell, "Directories")).toBeVisible();
    await expect(group(shell, "Files")).toBeVisible();
    await screenshot(shell, "tap-ls-entries");

    await candidate(shell, "src/").click();
    await expect(chip(shell, "src/")).toBeVisible();
    await expect(candidates(shell, "Files")).toHaveText(["main.c", "util.c"]);
    await screenshot(shell, "tap-ls-inside-src");

    await candidate(shell, "main.c").click();
    const ran = await runByTap(shell, "ls src/main.c");
    await expect(output(ran)).toHaveText("src/main.c");
  });

  test("a file name with a space is quoted and runs", async ({ shell }) => {
    await prepare(shell, 'cd "$(mktemp -d)" && echo inside > "my notes.txt"');
    await pickCommand(shell, "cat");
    await candidate(shell, "my notes.txt").click();
    await screenshot(shell, "tap-quoted-file");
    const ran = await runByTap(shell, "cat 'my notes.txt'");
    await expect(output(ran)).toHaveText("inside");
  });

  test("a directory with a space opens like any other", async ({ shell }) => {
    await prepare(
      shell,
      'cd "$(mktemp -d)" && mkdir "old files" && echo kept > "old files/a b.txt"',
    );
    await pickCommand(shell, "cat");
    await candidate(shell, "old files/").click();
    await expect(candidates(shell, "Files")).toHaveText(["a b.txt"]);
    await screenshot(shell, "tap-quoted-directory");
    await candidate(shell, "a b.txt").click();
    const ran = await runByTap(shell, "cat 'old files/a b.txt'");
    await expect(output(ran)).toHaveText("kept");
  });

  test("a word added after a chip lands in the middle of the line", async ({ shell }) => {
    await prepare(shell, 'cd "$(mktemp -d)" && echo A > a.txt && echo B > b.txt');
    await pickCommand(shell, "cat");
    await candidate(shell, "a.txt").click();
    await chip(shell, "cat").click();
    await composer(shell).getByRole("button", { name: "Add after" }).click();
    await expect(candidates(shell, "Files")).toHaveText(["a.txt", "b.txt"]);
    await screenshot(shell, "tap-add-after");
    await candidate(shell, "b.txt").click();
    const ran = await runByTap(shell, "cat b.txt a.txt");
    await expect(output(ran)).toHaveText(/^\s*B\s*A\s*$/);
  });

  test("tar takes a flag from the flags group", async ({ shell }) => {
    await prepare(shell, 'cd "$(mktemp -d)" && touch one.txt');
    await pickCommand(shell, "tar");
    await expect(group(shell, "Flags")).toBeVisible();
    await screenshot(shell, "tap-tar");
    await candidate(shell, "-c").click();
    await expect(chip(shell, "-c")).toBeVisible();
    await screenshot(shell, "tap-tar-after-flag");
  });

  test("a pipe brings the commands back", async ({ shell }) => {
    await prepare(shell, 'cd "$(mktemp -d)" && touch a b c');
    await pickCommand(shell, "ls");
    await composer(shell).getByRole("button", { name: "Pipe" }).click();
    await expect(chip(shell, "|")).toBeVisible();
    await expect(group(shell, "Commands")).toBeVisible();
    await screenshot(shell, "tap-after-pipe");

    await filterField(shell).fill("wc");
    await candidate(shell, "wc").click();
    const ran = await runByTap(shell, "ls | wc");
    await expect(output(ran)).toContainText("3");
  });

  test("a chip swaps status for log", async ({ shell }) => {
    await prepare(shell, `cd "$(mktemp -d)" && ${gitWithOneCommit}`);
    await pickCommand(shell, "git");
    await moreOf(shell, "subcommands").click();
    await candidate(shell, "status").click();

    await chip(shell, "status").click();
    const actions = composer(shell).getByRole("region", { name: "status, subcommand" });
    await actions.getByRole("button", { name: /^\d+ more subcommands$/ }).click();
    await expect(actions.getByRole("button", { name: "log", exact: true })).toBeVisible();
    await screenshot(shell, "tap-chip-alternatives");
    await actions.getByRole("button", { name: "log", exact: true }).click();
    await expect(chip(shell, "log")).toBeVisible();
    await expect(chip(shell, "status")).toHaveCount(0);

    await composer(shell).getByRole("button", { name: "Run" }).click();
    const ran = shell.getByRole("article", { name: "git log", exact: true });
    await expect(output(ran)).toContainText("one");
    await screenshot(shell, "tap-git-log-pager");
    await output(ran).click();
    await shell.keyboard.press("q");
    await expect(status(ran).getByLabel("exit 0")).toBeVisible();
  });

  test("hand-typed text becomes one quoted argument", async ({ shell }) => {
    await pickCommand(shell, "echo");
    await suggestions(shell).getByRole("button", { name: "Text" }).click();
    await composer(shell).getByRole("textbox", { name: "Text" }).fill("hello world");
    await composer(shell).getByRole("button", { name: "Add" }).click();
    await screenshot(shell, "tap-literal");
    const ran = await runByTap(shell, "echo 'hello world'");
    await expect(output(ran)).toHaveText("hello world");
  });

  test("the empty line offers recent lines and the palette finds older ones", async ({ shell }) => {
    for (const word of ["first", "second", "third"]) {
      await pickCommand(shell, "echo");
      await suggestions(shell).getByRole("button", { name: "Text" }).click();
      await composer(shell).getByRole("textbox", { name: "Text" }).fill(word);
      await composer(shell).getByRole("button", { name: "Add" }).click();
      await runByTap(shell, `echo ${word}`);
    }
    const recent = suggestions(shell).getByRole("region", { name: /^Recent/ });
    await expect(recent.getByRole("button", { name: "echo third", exact: true })).toBeVisible();
    await expect(recent.getByRole("button", { name: "echo first", exact: true })).toBeVisible();
    await screenshot(shell, "tap-recent");

    await composer(shell).getByRole("button", { name: "History" }).click();
    const palette = shell.getByRole("dialog", { name: "History" });
    await palette.getByRole("searchbox", { name: "Search history" }).fill("sec");
    await expect(palette.getByRole("button", { name: "echo second", exact: true })).toBeVisible();
    await screenshot(shell, "tap-history-palette");
    await palette.getByRole("button", { name: "echo second", exact: true }).click();
    await expect(chip(shell, "second")).toBeVisible();
    const ran = await runByTap(shell, "echo second");
    await expect(output(ran)).toHaveText("second");
  });
});

const gitWithOneCommit =
  "git init -q -b main && git -c user.name=walk -c user.email=walk@localhost commit -q --allow-empty -m one";

async function prepare(page: Page, line: string): Promise<void> {
  const ran = await runLine(page, line);
  await expect(status(ran).getByLabel("exit 0")).toBeVisible();
  await composer(page).getByRole("button", { name: "Keyboard", pressed: true }).click();
}

async function pickCommand(page: Page, name: string): Promise<void> {
  await filterField(page).fill(name);
  await candidate(page, name).click();
  await expect(chip(page, name)).toBeVisible();
}

async function runByTap(page: Page, line: string): Promise<Locator> {
  await composer(page).getByRole("button", { name: "Run" }).click();
  const ran = page.getByRole("article", { name: line, exact: true }).last();
  await expect(status(ran).getByLabel("exit 0")).toBeVisible();
  return ran;
}

function suggestions(page: Page): Locator {
  return composer(page).getByRole("region", { name: "Suggestions" });
}

function filterField(page: Page): Locator {
  return suggestions(page).getByRole("textbox", { name: "Filter or type a word" });
}

function group(page: Page, title: string): Locator {
  return suggestions(page).getByRole("heading", { name: new RegExp(`^${title}`) });
}

function moreOf(page: Page, title: string): Locator {
  return suggestions(page).getByRole("button", { name: new RegExp(`^\\d+ more ${title}$`) });
}

function candidates(page: Page, title: string): Locator {
  return suggestions(page)
    .getByRole("region", { name: new RegExp(`^${title}`) })
    .getByRole("listitem");
}

function candidate(page: Page, label: string): Locator {
  return suggestions(page).getByRole("listitem").getByRole("button", { name: label, exact: true });
}

function chip(page: Page, text: string): Locator {
  return composer(page)
    .getByRole("group", { name: "Command line" })
    .getByRole("button", { name: new RegExp(`^${escaped(text)}, `) });
}

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
