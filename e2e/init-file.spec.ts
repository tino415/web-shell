import type { Locator, Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import {
  answers,
  echo,
  initFile,
  keyRow,
  load,
  nameInHeader,
  openInitFile,
  ownButtons,
  pressInTheStatusLine,
  question,
  reload,
  removeTheInitFile,
  textOf,
  writeInitFile,
} from "./init-file-steps";
import {
  addVirtualAuthenticator,
  block,
  chooseFromTheMenu,
  closeEverySession,
  enroll,
  expect,
  openMenu,
  output,
  runLine,
  screenshot,
  startScreen,
  swipe,
  test,
} from "./support";

test.beforeEach(removeTheInitFile);
test.afterEach(removeTheInitFile);

test("The menu's example becomes a command of your own", async ({ shell }) => {
  const menu = await openMenu(shell);
  await screenshot(shell, "init-file-menu");
  await menu.getByRole("button", { name: "Open init file" }).click();
  await expect(nameInHeader(shell)).toHaveText("init.lisp");
  await shell.getByTestId("start-from-example").click();
  await expect(shell.locator('[data-definition="disk-space"]')).toBeVisible();
  await screenshot(shell, "init-file-example");

  await pressInTheStatusLine(shell, "Save and load");
  await expect(echo(shell)).toHaveText("Init file loaded");
  await expect(question(shell)).toHaveCount(0);
  expect(readFileSync(initFile, "utf8")).toContain("disk-space");

  await keyRow(shell).getByRole("button", { name: "Command" }).click();
  await shell.getByTestId("minibuffer-input").fill("disk");
  const disk = answers(shell).filter({ hasText: "Disk space" });
  await expect(disk).toContainText("C-x j");
  await screenshot(shell, "init-file-own-command");
  await disk.click();

  await expect(nameInHeader(shell)).toHaveText("*run* df -h");
  await expect(textOf(shell)).toContainText("Filesystem");
  await expect(shell.getByRole("article", { name: "df -h", exact: true })).toHaveCount(0);
  await screenshot(shell, "init-file-command-in-a-buffer");
});

test("A command of your own shows what it prints with no shell open", async ({ shell }) => {
  writeInitFile(readFileSync("src/web/lib/shell/init-example.lisp", "utf8"));
  await closeEverySession(shell);
  await reload(shell);
  await expect(startScreen(shell)).toBeVisible();
  await runCommand(shell, "Disk space");

  await expect(nameInHeader(shell)).toHaveText("*run* df -h");
  await expect(shell.getByRole("banner")).toContainText("Output");
  await expect(textOf(shell)).toContainText("Filesystem");
  await expect(ownButtons(shell).nth(0)).toHaveText(/Run again/);
  await expect(ownButtons(shell).nth(1)).toHaveText(/Close/);
  await screenshot(shell, "shell-run-with-no-shell");

  await keyRow(shell).getByRole("button", { name: "Run again" }).click();
  await expect(busyRing(shell)).toHaveCount(0);
  await expect(textOf(shell)).toContainText("Filesystem");
  await chooseFromTheMenu(shell, "Show buffers");
  const names = shell.getByRole("listbox", { name: "Buffers" }).locator(".row-title");
  await expect(names.filter({ hasText: "*run* df -h" })).toHaveCount(1);
  await expect(names.filter({ hasText: "*shell*" })).toHaveCount(0);
  await screenshot(shell, "shell-run-among-the-buffers");

  await keyRow(shell).getByRole("button", { name: "Close" }).click();
  await expect(nameInHeader(shell)).toHaveText("*run* df -h");
  await keyRow(shell).getByRole("button", { name: "Close" }).click();
  await expect(startScreen(shell)).toBeVisible();
});

test("Messages lists a command of your own with the line it sent", async ({ shell }) => {
  writeInitFile(readFileSync("src/web/lib/shell/init-example.lisp", "utf8"));
  await reload(shell);
  await keyRow(shell).getByRole("button", { name: "Disk" }).click();
  await expect(nameInHeader(shell)).toHaveText("*run* df -h");
  await expect(textOf(shell)).toContainText("Filesystem");

  const menu = await openMenu(shell);
  await menu.getByRole("button", { name: "Show messages" }).click();
  const rows = shell.getByRole("listbox", { name: "Messages" }).getByRole("option");
  const disk = rows.filter({ hasText: "Disk space" });
  await expect(disk.locator(".row-title")).toHaveText("Disk space");
  await expect(disk.locator(".detail")).toHaveText(/^init\.lisp, \d\d:\d\d:\d\d$/);
  await expect(disk.locator(".keys")).toHaveText("button");
  const line = disk.locator("xpath=following-sibling::li[1]");
  await expect(line.locator(".row-title")).toHaveText("$ df -h");
  await expect(line.locator(".row-title")).toHaveCSS("white-space", "pre-wrap");
  await expect(line.locator(".detail")).toHaveText("shell-run, in a buffer of its own");
  await expect(rows.last().locator(".row-title")).toHaveText("Show messages");
  await expect(rows.last().locator(".keys")).toHaveText("menu");
  await screenshot(shell, "messages-what-ran");

  await keyRow(shell).getByRole("button", { name: "Refresh" }).click();
  await expect(rows.last().locator(".row-title")).toHaveText("Refresh list");
  await disk.click();
  await expect(shell.getByRole("region", { name: "Disk space" })).toContainText("init.lisp");
  await keyRow(shell).getByRole("button", { name: "Close" }).click();
  await expect(disk).toBeVisible();
});

test("A mistake is said with its line, and the menu leads to it", async ({ shell }) => {
  writeInitFile('(defvar above t)\n\n(define-kye ctl-x-map "j" nil)\n');
  await reload(shell);
  const mistake = "init.lisp:3: Symbol's function definition is void: define-kye";
  await expect(echo(shell)).toHaveText(mistake);
  await expect(output(await runLine(shell, "echo works"))).toHaveText("works");

  await openInitFile(shell);
  await expect(echo(shell)).toHaveText(mistake);
  await expect(shell.getByTestId("diagram").locator('[aria-pressed="true"]')).toHaveText(
    /define-kye/,
  );
  await keyRow(shell).locator('[data-command="show-as-text"]').click();
  await expect(textOf(shell).locator(".cm-activeLine")).toContainText("define-kye");
  await screenshot(shell, "init-file-mistake");
  await textOf(shell).focus();
  await shell.keyboard.type(";");
  await load(shell);
  await expect(echo(shell)).toHaveText("Init file loaded");
  expect(readFileSync(initFile, "utf8")).toBe(
    '(defvar above t)\n\n;(define-kye ctl-x-map "j" nil)\n',
  );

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

test("A listing of your own is sorted, marked and acted on", async ({ shell }) => {
  await haveOwnCommand(
    shell,
    `(show-list "Branches"
    '((:title "main" :changed "2 days ago" :ahead 3)
      (:title "list-view" :changed "1 hour ago" :ahead 0)
      (:title "small-bugs" :changed "3 weeks ago" :ahead 12))
    :fields '((:changed "Last commit") (:ahead "Ahead" number))
    :sort :ahead
    :open (lambda (branch) (message "Switch to %s" branch))
    :actions '(("Delete" (lambda (branches)
                           (message "Delete %s" (string-join branches " and "))))))`,
  );
  await ownButton(shell).click();
  const rows = shell.getByRole("listbox", { name: "Branches" }).getByRole("option");
  await expect(rows.locator(".row-title")).toHaveText(["list-view", "main", "small-bugs"]);
  await expect(rows.first()).toContainText("1 hour ago");
  await rows.filter({ hasText: "main" }).locator(".row-title").click();
  await expect(echo(shell)).toHaveText("Switch to main");

  await shell.getByRole("checkbox", { name: "Mark main" }).click();
  await shell.getByRole("checkbox", { name: "Mark list-view" }).click();
  await screenshot(shell, "init-file-own-listing");
  const actions = shell.getByRole("toolbar", { name: "The marked rows" });
  await actions.getByRole("button", { name: "Delete" }).click();
  await expect(echo(shell)).toHaveText("Delete main and list-view");
});

test("A card of your own keeps its facts and every button in reach on a low screen", async ({
  shell,
}) => {
  const branches = Array.from({ length: 60 }, (_, index) => `branch-${index + 1}`);
  await haveOwnCommand(
    shell,
    `(show-card "main"
    '(("Last commit" . "2 days ago") ("Ahead" . 3))
    :kind "Branch"
    :actions '(${branches.map((branch) => `("${branch}" (lambda (from) (message "%s to ${branch}" from)))`).join(" ")}))`,
  );
  await ownButton(shell).click();
  const card = shell.getByRole("region", { name: "main" });
  await expect(card.locator("dd")).toHaveText(["2 days ago", "3"]);
  await shell.setViewportSize({ width: shell.viewportSize()!.width, height: 360 });
  const facts = await card.locator(".about").boundingBox();
  expect(facts!.height).toBeGreaterThan(60);
  await card.getByRole("button", { name: "branch-60" }).click();
  await expect(echo(shell)).toHaveText("main to branch-60");
});

test.describe("a command that reads the lines a line prints", () => {
  test.skip(({ isMobile }) => !isMobile, "the swipe keys are up by themselves on a phone");

  test("picks one of them with the swipe keys", async ({ shell }) => {
    await haveOwnCommand(
      shell,
      String.raw`(shell-send "echo picked"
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

async function runCommand(page: Page, words: string): Promise<void> {
  await chooseFromTheMenu(page, "Run command");
  await page.getByTestId("minibuffer-input").fill(words);
  await answers(page).filter({ hasText: words }).first().click();
}

async function haveOwnCommand(page: Page, body: string): Promise<void> {
  const command = `(defcommand own ()\n  :label "Own"\n  ${body})\n`;
  writeInitFile(`${command}(add-to-list 'touch-row 'own)\n`);
  await reload(page);
}

function ownButton(page: Page): Locator {
  return keyRow(page).getByRole("button", { name: "Own" });
}

function busyRing(page: Page): Locator {
  return page.getByRole("banner").getByRole("img", { name: "Busy" });
}

function colouredWords(page: Page): Locator {
  return textOf(page).locator(".cm-line span[class]");
}
