import type { Locator, Page } from "@playwright/test";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  addVirtualAuthenticator,
  block,
  connectionStatus,
  enroll,
  expect,
  homeOfTheAccount,
  openMenu,
  output,
  runLine,
  screenshot,
  startScreen,
  swipe,
  test,
} from "./support";

const folder = join(homeOfTheAccount(), ".config/web-shell");
const file = join(folder, "init.lisp");

test.beforeEach(removeTheInitFile);
test.afterEach(removeTheInitFile);

test("The menu's example becomes a command of your own", async ({ shell }) => {
  const menu = await openMenu(shell);
  await screenshot(shell, "init-file-menu");
  await menu.getByRole("button", { name: "Init file" }).click();
  await expect(nameInHeader(shell)).toHaveText("init.lisp");
  await expect(textOf(shell)).toContainText("defcommand disk-space");
  await expect(echo(shell)).toHaveText("An example, not saved yet. Load saves and runs it.");
  await screenshot(shell, "init-file-example");

  await expect(ownButtons(shell).first()).toHaveText(/Load/);
  await load(shell);
  await expect(question(shell)).toContainText("Make missing folder");
  await shell.getByTestId("minibuffer-input").fill("y");
  await shell.getByTestId("minibuffer-accept").click();
  await expect(echo(shell)).toHaveText("Init file loaded");
  expect(readFileSync(file, "utf8")).toContain("disk-space");

  await keyRow(shell).getByRole("button", { name: "Command" }).click();
  await shell.getByTestId("minibuffer-input").fill("disk");
  const disk = answers(shell).filter({ hasText: "Disk" });
  await expect(disk).toContainText("C-x j");
  await screenshot(shell, "init-file-own-command");
  await disk.click();

  await expect(output(block(shell, "df -h"))).toContainText("Filesystem");
  await expect(ownButtons(shell).first()).toHaveText(/Disk/);
  await keyRow(shell).getByRole("button", { name: "Disk" }).click();
  await expect(shell.getByRole("article", { name: "df -h", exact: true })).toHaveCount(2);
  await screenshot(shell, "init-file-command-in-a-shell");
});

test("A mistake is said with its line, and the menu leads to it", async ({ shell }) => {
  writeInitFile('(defvar above t)\n\n(define-kye ctl-x-map "j" nil)\n');
  await reload(shell);
  const mistake = "init.lisp:3: Symbol's function definition is void: define-kye";
  await expect(echo(shell)).toHaveText(mistake);
  await expect(output(await runLine(shell, "echo works"))).toHaveText("works");

  await openInitFile(shell);
  await expect(echo(shell)).toHaveText(mistake);
  await expect(textOf(shell).locator(".cm-activeLine")).toContainText("define-kye");
  await screenshot(shell, "init-file-mistake");
  await textOf(shell).focus();
  await shell.keyboard.type(";");
  await load(shell);
  await expect(echo(shell)).toHaveText("Init file loaded");
  expect(readFileSync(file, "utf8")).toBe('(defvar above t)\n\n;(define-kye ctl-x-map "j" nil)\n');

  await expect(colouredWords(shell).first()).toBeVisible();
  await reload(shell);
  await expect(nameInHeader(shell)).toHaveText("init.lisp");
  await expect(colouredWords(shell).first()).toBeVisible();
  await expect(ownButtons(shell).first()).toHaveText(/Load/);
});

test("Quit stops a file that never ends, and a reload skips it", async ({ shell }) => {
  writeInitFile("(while t)\n");
  await reload(shell);
  await expect(busyRing(shell)).toBeVisible();
  await expect(output(await runLine(shell, "echo answers"))).toHaveText("answers");
  await screenshot(shell, "init-file-never-ends");
  await keyRow(shell).getByRole("button", { name: "Quit" }).click();
  await expect(echo(shell)).toHaveText("init.lisp:1: Quit");
  await expect(busyRing(shell)).toHaveCount(0);

  await reload(shell);
  await expect(busyRing(shell)).toBeVisible();
  await reload(shell);
  await expect(echo(shell)).toHaveText(
    "Init file skipped: it did not finish last time. Load tries it again.",
  );
  await expect(busyRing(shell)).toHaveCount(0);
});

test("The file runs after the login, before any shell is open", async ({ page }) => {
  writeInitFile('(message "ran")\n');
  await addVirtualAuthenticator(page);
  await enroll(page);
  await expect(startScreen(page)).toBeVisible();
  await expect(echo(page)).toHaveText("ran");
});

test.describe("a command that reads the lines a line prints", () => {
  test.skip(({ isMobile }) => !isMobile, "the swipe keys are up by themselves on a phone");

  test("picks one of them with the swipe keys", async ({ shell }) => {
    await haveOwnCommand(
      shell,
      String.raw`(shell-run "echo picked"
        (completing-read "Fruit: " (shell-lines "printf '%s\\n' apple 'blood orange' cherry") t))`,
    );
    await ownButton(shell).click();
    await expect(answers(shell)).toHaveText(["apple", "blood orange", "cherry"]);
    await swipe(shell, "blodorange", question(shell).locator(".keys"));
    await expect(shell.getByTestId("minibuffer-input")).toHaveValue("blood orange");
    await screenshot(shell, "init-file-lines-to-pick-from");
    await shell.getByTestId("minibuffer-accept").click();
    await expect(output(block(shell, "echo picked 'blood orange'"))).toHaveText(
      "picked blood orange",
    );
  });

  test("says why a line fails and opens no sheet", async ({ shell }) => {
    await haveOwnCommand(
      shell,
      `(completing-read "Pick: " (shell-lines "echo no such thing >&2; exit 4") t)`,
    );
    await ownButton(shell).click();
    await expect(echo(shell)).toHaveText(
      "no such thing (status 4 from echo no such thing >&2; exit 4)",
    );
    await expect(question(shell)).toHaveCount(0);
    await screenshot(shell, "init-file-line-that-fails");
  });

  test("ends with Quit while the line is slow", async ({ shell }) => {
    await haveOwnCommand(shell, `(completing-read "Pick: " (shell-lines "sleep 8") t)`);
    const startedAt = Date.now();
    await ownButton(shell).click();
    await expect(busyRing(shell)).toBeVisible();
    await screenshot(shell, "init-file-slow-line");
    await keyRow(shell).getByRole("button", { name: "Quit" }).click();
    await expect(busyRing(shell)).toHaveCount(0, { timeout: 1000 });
    await shell.waitForTimeout(startedAt + 10_000 - Date.now());
    await expect(question(shell)).toHaveCount(0);
    await expect(busyRing(shell)).toHaveCount(0);
  });
});

async function haveOwnCommand(page: Page, body: string): Promise<void> {
  const command = `(defcommand own ()\n  :label "Own"\n  ${body})\n`;
  writeInitFile(`${command}(add-to-list 'touch-row 'own)\n`);
  await reload(page);
}

function ownButton(page: Page): Locator {
  return keyRow(page).getByRole("button", { name: "Own" });
}

function removeTheInitFile(): void {
  rmSync(folder, { recursive: true, force: true });
}

function writeInitFile(text: string): void {
  mkdirSync(folder, { recursive: true });
  writeFileSync(file, text);
}

async function reload(page: Page): Promise<void> {
  await page.reload();
  await expect(connectionStatus(page)).toHaveText("Connected");
}

async function openInitFile(page: Page): Promise<void> {
  const menu = await openMenu(page);
  await menu.getByRole("button", { name: "Init file" }).click();
  await expect(nameInHeader(page)).toHaveText("init.lisp");
}

async function load(page: Page): Promise<void> {
  await keyRow(page).locator('[data-command="load-init-file"]').click();
}

function question(page: Page): Locator {
  return page.getByTestId("minibuffer");
}

function answers(page: Page): Locator {
  return page.getByRole("listbox", { name: "Candidates" }).getByRole("option");
}

function keyRow(page: Page): Locator {
  return page.getByRole("toolbar", { name: "Commands" });
}

function ownButtons(page: Page): Locator {
  return keyRow(page).locator("button:not(.sticky)");
}

function echo(page: Page): Locator {
  return page.getByTestId("echo-area");
}

function busyRing(page: Page): Locator {
  return page.getByRole("banner").getByRole("img", { name: "Busy" });
}

function textOf(page: Page): Locator {
  return page.getByTestId("text-view").locator(".cm-content");
}

function colouredWords(page: Page): Locator {
  return textOf(page).locator(".cm-line span[class]");
}

function nameInHeader(page: Page): Locator {
  return page.getByRole("banner").getByRole("heading", { level: 1 });
}
