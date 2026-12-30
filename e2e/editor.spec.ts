import type { Locator, Page } from "@playwright/test";
import { mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import {
  addVirtualAuthenticator,
  closeCurrentSession,
  composer,
  connectionStatus,
  enroll,
  expect,
  homeOfTheAccount,
  runLine,
  screenshot,
  startFreshSession,
  status,
  test,
} from "./support";

test("C-x C-f opens a file from the keyboard", async ({ shell }) => {
  const file = fileWith("typed.txt", "opened by keys\n");

  await shell.keyboard.press("Control+x");
  await expect(shell.getByTestId("prefix-sheet")).toBeVisible();
  await shell.keyboard.press("Control+f");
  await expect(minibufferInput(shell)).toBeFocused();
  await minibufferInput(shell).fill(file);
  await shell.keyboard.press("Enter");

  await expect(textOf(shell)).toHaveText("opened by keys");
});

test("C-x C-f opens a file from the buttons", async ({ shell }) => {
  const file = fileWith("tapped.txt", "opened by taps\n");

  await keyRow(shell).locator('[data-key="C-x"]').click();
  await shell.getByTestId("prefix-sheet").locator('[data-key="C-f"]').click();
  await minibufferInput(shell).fill(file);
  await shell.getByTestId("minibuffer-accept").click();

  await expect(textOf(shell)).toHaveText("opened by taps");
});

test("C-x C-f lists the names, and two taps open a file in a folder", async ({ shell }) => {
  const folder = folderInHome();
  await goTo(shell, folder);

  await askForAFile(shell);
  await expect(minibufferInput(shell)).toHaveValue(`~/${basename(folder)}/`);
  await expect(names(shell)).toHaveText(["plans/", "sketches/", "notes.txt", "paper.txt"]);
  await screenshot(shell, "editor-file-names");
  await name(shell, "plans/").click();
  await expect(minibufferInput(shell)).toHaveValue(`~/${basename(folder)}/plans/`);
  await expect(names(shell)).toHaveText(["autumn.txt", "spring.txt"]);
  await name(shell, "spring.txt").click();

  await expect(textOf(shell)).toHaveText("sow peas");
  await expect(nameInHeader(shell)).toHaveText("spring.txt");
  await shell.keyboard.press("Control+x");
  await shell.keyboard.press("Control+f");
  await expect(minibufferInput(shell)).toHaveValue(`~/${basename(folder)}/plans/`);
  await expect(names(shell)).toHaveText(["autumn.txt", "spring.txt"]);
  await screenshot(shell, "editor-file-names-in-a-file");
  await shell.keyboard.press("Control+g");
});

test("The names narrow as you type", async ({ shell }) => {
  const folder = folderInHome();
  await goTo(shell, folder);

  await askForAFile(shell);
  await expect(names(shell)).toHaveCount(4);
  await minibufferInput(shell).pressSequentially("p");
  await expect(names(shell)).toHaveText(["plans/", "paper.txt"]);
  await shell.keyboard.type("a");
  await expect(names(shell)).toHaveText(["paper.txt"]);
  await shell.keyboard.press("Tab");
  await expect(minibufferInput(shell)).toHaveValue(`~/${basename(folder)}/paper.txt`);
  await minibufferInput(shell).fill(`~/${basename(folder)}/.`);
  await expect(names(shell)).toHaveText([".hidden"]);
  await shell.keyboard.press("Control+g");
});

test("The end of a long path stays in view after a tap and after Tab", async ({ shell }) => {
  const folder = mkdtempSync(join(homeOfTheAccount(), "walk-"));
  mkdirSync(join(folder, "projects-of-the-year/autumn-and-winter/notes"), { recursive: true });
  await goTo(shell, folder);

  await askForAFile(shell);
  await name(shell, "projects-of-the-year/").click();
  await name(shell, "autumn-and-winter/").click();
  await expect(names(shell)).toHaveText(["notes/"]);
  await screenshot(shell, "editor-long-path");
  expect(await hiddenOnTheRight(minibufferInput(shell))).toBeLessThanOrEqual(1);
  await shell.keyboard.press("Tab");
  await expect(names(shell)).toHaveCount(0);
  expect(await hiddenOnTheRight(minibufferInput(shell))).toBeLessThanOrEqual(1);
  await shell.keyboard.press("Control+g");
});

test("a file opens from Files, is edited, saved and reads back changed", async ({ shell }) => {
  const file = fileWith("todo.txt", "buy milk\n");
  await openFromFiles(shell, file);
  await expect(textOf(shell)).toHaveText("buy milk");
  await expect(textOf(shell)).toBeFocused();
  await expect(nameInHeader(shell)).toHaveText("todo.txt");

  await writeInFront(shell, "call home, ");
  await screenshot(shell, "editor-text");
  await save(shell);
  await expect(echo(shell)).toHaveText(`Wrote ${file}`);
  await screenshot(shell, "editor-saved");
  expect(readFileSync(file, "utf8")).toBe("call home, buy milk\n");
});

test("Cut takes the word the page selected", async ({ shell }) => {
  const file = fileWith("cut.txt", "alpha beta gamma\n");
  await openFromFiles(shell, file);
  await textOf(shell).click();
  await selectInFirstLine(shell, "beta");

  await keyRow(shell).locator('[data-command="kill-region"]').click();
  await expect(textOf(shell)).toHaveText("alpha  gamma");
});

test("the mark still extends the region after a page down and up", async ({ shell }) => {
  await openFromFiles(shell, fileWith("pages.txt", numberedLines(300)));
  await textOf(shell).click();
  await shell.keyboard.press("Alt+Shift+<");
  await keyRow(shell).locator('[data-command="set-mark-command"]').click();

  await shell.keyboard.press("Control+v");
  await shell.keyboard.press("Alt+v");
  await shell.keyboard.press("Control+f");
  await shell.keyboard.press("Control+f");
  await expect.poll(() => selectedText(shell)).toBe("li");
});

test("a file with mixed line endings shows them and keeps them", async ({ shell }) => {
  const file = fileWith("mixed.txt", "one\r\ntwo\nthree\r\nfour\n");
  await openFromFiles(shell, file);
  await expect(textOf(shell).locator(".cm-line")).toHaveText(["one␍", "two", "three␍", "four", ""]);
  await screenshot(shell, "editor-mixed-line-endings");

  await textOf(shell).click();
  await shell.keyboard.press("Alt+Shift+<");
  await shell.keyboard.type("x");
  await save(shell);
  await expect(echo(shell)).toHaveText(`Wrote ${file}`);
  expect(readFileSync(file, "utf8")).toBe("xone\r\ntwo\nthree\r\nfour\n");
});

test("going back to an open file shows the lines that were on screen", async ({ shell }) => {
  await openFromFiles(shell, fileWith("long.txt", numberedLines(300)));
  await textOf(shell).click();
  for (let page = 0; page < 6; page++) await shell.keyboard.press("Control+v");
  await afterTheNextPaint(shell);
  await scroller(shell).evaluate((box) => (box.scrollTop = 1000));
  await expect(textOf(shell)).toContainText("line 60");

  await showBuffer(shell, "*shell*");
  await expect(textOf(shell)).toHaveCount(0);
  await showBuffer(shell, "long.txt");
  await expect.poll(() => scrollTopOf(shell)).toBe(1000);
});

test("going back to a file never scrolled keeps its first line on screen", async ({ shell }) => {
  await openFromFiles(shell, fileWith("low.txt", numberedLines(300)));
  const box = (await scroller(shell).boundingBox())!;
  await shell.mouse.click(box.x + 40, box.y + box.height - 60);

  await showBuffer(shell, "*shell*");
  await expect(textOf(shell)).toHaveCount(0);
  await showBuffer(shell, "low.txt");
  await expect(textOf(shell)).toContainText("line 1");
  expect(await scrollTopOf(shell)).toBe(0);
});

test("a revert keeps the lines on screen", async ({ shell }) => {
  const file = fileWith("long.txt", numberedLines(300));
  await openFromFiles(shell, file);
  await textOf(shell).click();
  for (let page = 0; page < 6; page++) await shell.keyboard.press("Control+v");
  await afterTheNextPaint(shell);
  await scroller(shell).evaluate((box) => (box.scrollTop = 1000));
  await expect(textOf(shell)).toContainText("line 60");

  writeFileSync(file, numberedLines(300).replace("line 2\n", "two\n").replace("line 299", "last"));
  await runCommand(shell, "revert-buffer");
  await expect(echo(shell)).toHaveText("Reverted long.txt");
  await expect.poll(() => scrollTopOf(shell)).toBe(1000);
});

test("a file the editor refuses opens in the viewer of today", async ({ shell }) => {
  const file = fileWith("photo.txt", Buffer.from("﻿one", "utf16le"));
  const files = await openFromFiles(shell, file);
  await expect(files.getByRole("region", { name: "Text of the file" })).toHaveText("one");
  await files.getByRole("button", { name: "Close files" }).click();
  await expect(composer(shell)).toBeVisible();
});

test("a reload brings the file back with its unsaved text", async ({ shell }) => {
  const file = fileWith("plan.txt", "still here\n");
  await openFromFiles(shell, file);
  await writeInFront(shell, "not saved, ");

  await shell.reload();
  await expect(connectionStatus(shell)).toHaveText("Connected");
  await expect(textOf(shell)).toHaveText("not saved, still here");
  await expect(nameInHeader(shell)).toHaveText("plan.txt");
  expect(readFileSync(file, "utf8")).toBe("still here\n");

  await save(shell);
  await expect(echo(shell)).toHaveText(`Wrote ${file}`);
  expect(readFileSync(file, "utf8")).toBe("not saved, still here\n");
});

test("a save over a file changed on disk asks first", async ({ shell }) => {
  const file = fileWith("notes.txt", "mine\n");
  await openFromFiles(shell, file);
  await writeInFront(shell, "still ");
  writeFileSync(file, "theirs\n");
  utimesSync(file, new Date(), new Date(Date.now() + 5000));

  await save(shell);
  const question = shell.getByTestId("minibuffer");
  await expect(question).toContainText("notes.txt changed on disk; save anyway? (y or n) ");
  await expect(question.locator(".prompt")).toHaveJSProperty(
    "scrollWidth",
    await widthOf(question),
  );
  await screenshot(shell, "editor-changed-on-disk");
  await minibufferInput(shell).fill("n");
  await shell.getByTestId("minibuffer-accept").click();
  await expect(echo(shell)).toHaveText("Not saved");
  expect(readFileSync(file, "utf8")).toBe("theirs\n");

  await save(shell);
  await expect(question).toBeVisible();
  await minibufferInput(shell).fill("y");
  await shell.getByTestId("minibuffer-accept").click();
  await expect(echo(shell)).toHaveText(`Wrote ${file}`);
  expect(readFileSync(file, "utf8")).toBe("still mine\n");
});

test("Log out asks before it loses unsaved text, and then forgets it", async ({ page: shell }) => {
  await addVirtualAuthenticator(shell);
  await enroll(shell);
  await startFreshSession(shell);
  const file = fileWith("secret.txt", "saved\n");
  await openFromFiles(shell, file);
  await writeInFront(shell, "never ");

  await logOut(shell);
  await expect(shell.getByTestId("minibuffer")).toContainText(
    "secret.txt is not saved; log out and lose the changes? (y or n) ",
  );
  await screenshot(shell, "editor-log-out");
  await minibufferInput(shell).fill("n");
  await shell.getByTestId("minibuffer-accept").click();
  await expect(textOf(shell)).toHaveText("never saved");

  await logOut(shell);
  await minibufferInput(shell).fill("y");
  await shell.getByTestId("minibuffer-accept").click();
  const logIn = shell.getByRole("button", { name: "Log in with a passkey" });
  await expect(logIn).toBeVisible();
  expect(await shell.evaluate(() => localStorage.getItem("web-shell.buffers"))).toBeNull();
  await logIn.click();
  await expect(connectionStatus(shell)).toHaveText("Connected");
  await closeCurrentSession(shell);
});

function fileWith(name: string, contents: string | Buffer): string {
  const file = join(mkdtempSync(join(tmpdir(), "editor-walk-")), name);
  writeFileSync(file, contents);
  return file;
}

function folderInHome(): string {
  const folder = mkdtempSync(join(homeOfTheAccount(), "editor-walk-"));
  for (const inside of ["plans", "sketches"]) mkdirSync(join(folder, inside));
  const texts = {
    "notes.txt": "buy milk\n",
    "paper.txt": "white\n",
    ".hidden": "",
    "plans/autumn.txt": "pick apples\n",
    "plans/spring.txt": "sow peas\n",
  };
  for (const [name, text] of Object.entries(texts)) writeFileSync(join(folder, name), text);
  return folder;
}

function numberedLines(count: number): string {
  return Array.from({ length: count }, (_, index) => `line ${index + 1}\n`).join("");
}

async function goTo(page: Page, folder: string): Promise<void> {
  const cd = await runLine(page, `cd ${folder}`);
  await expect(status(cd).getByLabel("exit 0")).toBeVisible();
}

async function askForAFile(page: Page): Promise<void> {
  await keyRow(page).locator('[data-key="C-x"]').click();
  await page.getByTestId("prefix-sheet").locator('[data-key="C-f"]').click();
  await expect(minibufferInput(page)).toBeFocused();
}

async function openFromFiles(page: Page, file: string): Promise<Locator> {
  await goTo(page, dirname(file));
  await page.getByRole("banner").getByRole("button", { name: "Files" }).click();
  const files = page.getByRole("dialog", { name: "Files" });
  await files.getByRole("button", { name: `${basename(file)}, file`, exact: true }).click();
  return files;
}

async function writeInFront(page: Page, text: string): Promise<void> {
  await textOf(page).click();
  await page.keyboard.press("Control+p");
  await page.keyboard.press("Control+a");
  await page.keyboard.type(text);
}

async function selectInFirstLine(page: Page, word: string): Promise<void> {
  await textOf(page)
    .locator(".cm-line")
    .first()
    .evaluate((line, wanted) => {
      const text = line.firstChild!;
      const from = text.textContent!.indexOf(wanted);
      getSelection()!.setBaseAndExtent(text, from, text, from + wanted.length);
    }, word);
  await expect(page.locator(".cm-selectionBackground")).toBeVisible();
}

function selectedText(page: Page): Promise<string> {
  return page.evaluate(() => getSelection()!.toString());
}

async function save(page: Page): Promise<void> {
  await keyRow(page).locator('[data-command="save-buffer"]').click();
}

async function runCommand(page: Page, name: string): Promise<void> {
  await keyRow(page).locator('[data-command="execute-extended-command"]').click();
  await minibufferInput(page).fill(name);
  await page.getByTestId("minibuffer-accept").click();
}

async function showBuffer(page: Page, name: string): Promise<void> {
  await keyRow(page).getByRole("button", { name: "Buffer" }).click();
  await page
    .getByRole("listbox", { name: "Candidates" })
    .getByRole("option")
    .filter({ hasText: name })
    .first()
    .click();
}

async function logOut(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Menu" }).click();
  await page.getByRole("dialog", { name: "Menu" }).getByRole("button", { name: "Log out" }).click();
}

function afterTheNextPaint(page: Page): Promise<void> {
  return page.evaluate(
    () =>
      new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  );
}

function textOf(page: Page): Locator {
  return page.getByTestId("text-view").locator(".cm-content");
}

function scroller(page: Page): Locator {
  return page.getByTestId("text-view").locator(".cm-scroller");
}

function scrollTopOf(page: Page): Promise<number> {
  return scroller(page).evaluate((box) => Math.round(box.scrollTop));
}

function hiddenOnTheRight(input: Locator): Promise<number> {
  return input.evaluate((box) => box.scrollWidth - box.clientWidth - box.scrollLeft);
}

function widthOf(sheet: Locator): Promise<number> {
  return sheet.locator(".prompt").evaluate((prompt) => prompt.clientWidth);
}

function echo(page: Page): Locator {
  return page.getByTestId("echo-area");
}

function names(page: Page): Locator {
  return page.getByRole("listbox", { name: "Candidates" }).getByRole("option");
}

function name(page: Page, label: string): Locator {
  return names(page).getByText(label, { exact: true });
}

function minibufferInput(page: Page): Locator {
  return page.getByTestId("minibuffer-input");
}

function keyRow(page: Page): Locator {
  return page.getByRole("toolbar", { name: "Commands" });
}

function nameInHeader(page: Page): Locator {
  return page.getByRole("banner").getByRole("heading", { level: 1 });
}
