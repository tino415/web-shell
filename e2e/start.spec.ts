import type { Locator, Page } from "@playwright/test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import {
  block,
  closeCurrentSession,
  closeEverySession,
  closeSettings,
  composer,
  connectionStatus,
  expect,
  homeOfTheAccount,
  openSettings,
  output,
  runLine,
  screenshot,
  settings,
  startScreen,
  startShellFromTheStartScreen,
  test,
} from "./support";

test("The start screen opens a file, a folder, a shell and scratch", async ({ shell }) => {
  const folder = mkdtempSync(join(tmpdir(), "web-shell-start-"));
  const file = join(folder, "note.txt");
  writeFileSync(file, "read me\n");
  await closeEverySession(shell);
  await expect(startScreen(shell)).toBeVisible();
  await expect(heading(shell)).toHaveText("web-shell");
  await expect(startScreen(shell).getByRole("button", { name: /^Buffers/ })).toHaveCount(0);
  await screenshot(shell, "start-screen");

  await startWith(shell, "Open a file");
  await minibufferInput(shell).fill(file);
  await shell.keyboard.press("Enter");
  await expect(textOf(shell)).toHaveText("read me");
  await killBuffer(shell);

  await startWith(shell, "Open a folder");
  await expect(files(shell).locator("[aria-current=true]")).toHaveText("~");
  await files(shell).getByRole("button", { name: "Close files" }).click();

  await startWith(shell, "Scratch");
  await expect(heading(shell)).toHaveText("*scratch*");
  await killBuffer(shell);

  await startShellFromTheStartScreen(shell);
  await expect(output(await runLine(shell, "echo started"))).toHaveText("started");
});

test("Open a file lists the names in the home folder", async ({ shell }) => {
  const folder = mkdtempSync(join(homeOfTheAccount(), "web-shell-start-"));
  writeFileSync(join(folder, "near.txt"), "close by\n");
  await closeEverySession(shell);

  await startWith(shell, "Open a file");
  await expect(minibufferInput(shell)).toHaveValue("~/");
  const names = shell.getByRole("listbox", { name: "Candidates" }).getByRole("option");
  await expect(names.first()).toBeVisible();
  await screenshot(shell, "start-file-names");
  await names.getByText(`${basename(folder)}/`, { exact: true }).click();
  await names.getByText("near.txt", { exact: true }).click();
  await expect(textOf(shell)).toHaveText("close by");
});

test("A reload brings the shell on screen back with its blocks", async ({ shell }) => {
  await runLine(shell, "echo still here");
  await shell.reload();
  await expect(connectionStatus(shell)).toHaveText("Connected");
  await expect(output(block(shell, "echo still here"))).toHaveText("still here");
  await expect(composer(shell)).toBeVisible();
  await expect(startScreen(shell)).toHaveCount(0);
});

test("A reload after the shell was closed elsewhere shows the start screen", async ({ shell }) => {
  await closeOtherSessions(shell);
  await runLine(shell, "echo soon gone");
  await shell.goto("about:blank");
  const elsewhere = await shell.context().newPage();
  await elsewhere.goto("/");
  await expect(composer(elsewhere)).toBeVisible();
  await closeCurrentSession(elsewhere);
  await expect(elsewhere.getByText("No session is open.")).toBeVisible();
  await elsewhere.close();

  await shell.goto("/");
  await expect(connectionStatus(shell)).toHaveText("Connected");
  await expect(startScreen(shell)).toBeVisible();
  await expect(composer(shell)).toBeHidden();
});

test("Closing the last shell shows the start screen, and no shell starts", async ({ shell }) => {
  await closeOtherSessions(shell);
  await closeCurrentSession(shell);
  await expect(settings(shell).getByText("No session is open.")).toBeVisible();
  await closeSettings(shell);
  await expect(startScreen(shell)).toBeVisible();

  await shell.reload();
  await expect(connectionStatus(shell)).toHaveText("Connected");
  await expect(startScreen(shell)).toBeVisible();
  const drawer = await openSettings(shell);
  await expect(drawer.getByText("No session is open.")).toBeVisible();
  await closeSettings(shell);
});

test("Open a folder walks folders and opens a file with no shell open", async ({ shell }) => {
  const folder = mkdtempSync(join(homeOfTheAccount(), "web-shell-start-"));
  mkdirSync(join(folder, "inner"));
  writeFileSync(join(folder, "inner", "deep.txt"), "found it\n");
  await closeEverySession(shell);

  await startWith(shell, "Open a folder");
  await files(shell)
    .getByRole("button", { name: `${basename(folder)}, folder`, exact: true })
    .click();
  await files(shell).getByRole("button", { name: "inner, folder", exact: true }).click();
  await expect(files(shell).getByRole("button", { name: "cd here" })).toHaveCount(0);
  await expect(files(shell).getByRole("button", { name: "Add deep.txt" })).toHaveCount(0);
  await screenshot(shell, "start-files-without-a-shell");
  await files(shell).getByRole("button", { name: "deep.txt, file", exact: true }).click();
  await expect(files(shell)).toBeHidden();
  await expect(textOf(shell)).toHaveText("found it");
  await expect(heading(shell)).toHaveText("deep.txt");
});

test("The row that runs the row under the cursor ends, with no buffer open", async ({ shell }) => {
  await closeEverySession(shell);
  await expect(startScreen(shell)).toBeVisible();
  await shell.keyboard.press("Control+h");
  await shell.keyboard.press("c");
  await shell.getByRole("searchbox", { name: "Filter" }).fill("list-run-row");
  await shell.getByRole("option", { name: "list-run-row" }).click();
  await shell
    .getByRole("toolbar", { name: "Commands" })
    .getByRole("button", { name: "Close" })
    .click();
  await expect(startScreen(shell)).toBeVisible();
});

test("`C-x C-f` with a folder opens it in Files", async ({ shell }) => {
  const folder = mkdtempSync(join(tmpdir(), "web-shell-start-"));
  writeFileSync(join(folder, "inside.txt"), "");
  await shell.keyboard.press("Control+x");
  await shell.keyboard.press("Control+f");
  await minibufferInput(shell).fill(folder);
  await shell.keyboard.press("Enter");
  await expect(files(shell).locator("[aria-current=true]")).toHaveText(basename(folder));
  await expect(files(shell).getByRole("button", { name: "inside.txt, file" })).toBeVisible();
  await files(shell).getByRole("button", { name: "Close files" }).click();
});

async function startWith(page: Page, label: string): Promise<void> {
  await startScreen(page).getByRole("button", { name: label }).click();
}

async function closeOtherSessions(page: Page): Promise<void> {
  const drawer = await openSettings(page);
  const others = drawer
    .getByRole("listitem")
    .filter({ hasNot: page.locator("[aria-current=true]") })
    .getByRole("button", { name: /^Close session on / });
  for (let left = await others.count(); left > 0; left--) {
    await others.first().click();
    await expect(others).toHaveCount(left - 1);
  }
  await closeSettings(page);
}

async function killBuffer(page: Page): Promise<void> {
  await page.keyboard.press("Control+x");
  await page.keyboard.press("k");
  await expect(startScreen(page)).toBeVisible();
}

function heading(page: Page): Locator {
  return page.getByRole("banner").getByRole("heading", { level: 1 });
}

function files(page: Page): Locator {
  return page.getByRole("dialog", { name: "Files" });
}

function textOf(page: Page): Locator {
  return page.getByTestId("text-view").locator(".cm-content");
}

function minibufferInput(page: Page): Locator {
  return page.getByTestId("minibuffer-input");
}
