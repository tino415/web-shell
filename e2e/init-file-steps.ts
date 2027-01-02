import type { Locator, Page } from "@playwright/test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { connectionStatus, expect, homeOfTheAccount, openMenu } from "./support";

const folder = join(homeOfTheAccount(), ".config/web-shell");
export const initFile = join(folder, "init.lisp");

export function removeTheInitFile(): void {
  rmSync(folder, { recursive: true, force: true });
}

export function writeInitFile(text: string): void {
  mkdirSync(folder, { recursive: true });
  writeFileSync(initFile, text);
}

export async function reload(page: Page): Promise<void> {
  await page.reload();
  await expect(connectionStatus(page)).toHaveText("Connected");
}

export async function openInitFile(page: Page): Promise<void> {
  const menu = await openMenu(page);
  await menu.getByRole("button", { name: "Open init file" }).click();
  await expect(nameInHeader(page)).toHaveText("init.lisp");
}

export async function load(page: Page): Promise<void> {
  await keyRow(page).locator('[data-command="load-init-file"]').click();
}

export function fileStatus(page: Page): Locator {
  return page.getByTestId("file-status");
}

export function wordsOfTheStatus(page: Page): Locator {
  return fileStatus(page).locator(".words");
}

export async function pressInTheStatusLine(page: Page, label: string): Promise<void> {
  await fileStatus(page).getByRole("button", { name: label, exact: true }).click();
}

export function question(page: Page): Locator {
  return page.getByTestId("minibuffer");
}

export function answers(page: Page): Locator {
  return page.getByRole("listbox", { name: "Candidates" }).getByRole("option");
}

export function keyRow(page: Page): Locator {
  return page.getByRole("toolbar", { name: "Commands" });
}

export function ownButtons(page: Page): Locator {
  return keyRow(page).locator("button:not(.sticky)");
}

export function echo(page: Page): Locator {
  return page.getByTestId("echo-area");
}

export function textOf(page: Page): Locator {
  return page.getByTestId("text-view").locator(".cm-content");
}

export function nameInHeader(page: Page): Locator {
  return page.getByRole("banner").getByRole("heading", { level: 1 });
}
