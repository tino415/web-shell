import type { Locator, Page } from "@playwright/test";
import { block, composer, expect, runLine, screenshot, status, test } from "./support";

test("Files walks folders, runs cd and adds a path to the line", async ({ shell }) => {
  const prepared = await runLine(
    shell,
    "mkdir -p /tmp/files-walk/inner && touch '/tmp/files-walk/two words.txt' && cd /tmp/files-walk",
  );
  await expect(status(prepared).getByLabel("exit 0")).toBeVisible();
  await expect(directoryInHeader(shell, "/tmp/files-walk")).toBeVisible();

  const files = await openFiles(shell);
  await expect(files.locator("[aria-current=true]")).toHaveText("files-walk");
  await expect(rows(files)).toHaveCount(2);
  await expect(rows(files).nth(0)).toHaveAccessibleName("inner, folder");
  await expect(rows(files).nth(1)).toHaveAccessibleName("two words.txt, file");
  await screenshot(shell, "files-open");

  await rows(files).nth(0).click();
  await expect(files.getByText("This folder is empty.")).toBeVisible();
  await files.getByRole("button", { name: "cd here" }).click();
  await expect(files).toBeHidden();
  await expect(directoryInHeader(shell, "/tmp/files-walk/inner")).toBeVisible();
  await expect(status(block(shell, "cd /tmp/files-walk/inner")).getByLabel("exit 0")).toBeVisible();
  await screenshot(shell, "files-cd");

  await openFiles(shell);
  await files.getByRole("button", { name: "Up one folder" }).click();
  await files.getByRole("button", { name: "two words.txt, file" }).click();
  await expect(files).toBeHidden();
  await expect(composer(shell).getByRole("combobox", { name: "Command line" })).toHaveValue(
    "'/tmp/files-walk/two words.txt'",
  );
  const cleared = await runLine(shell, "cd && rm -rf /tmp/files-walk");
  await expect(status(cleared).getByLabel("exit 0")).toBeVisible();
});

test("a tap outside the sheet closes it and a tap inside does not", async ({ shell }) => {
  const files = await openFiles(shell);
  await files.getByRole("heading", { name: "Files" }).click();
  await expect(files).toBeVisible();
  await shell.mouse.click(20, 20);
  await expect(files).toBeHidden();
});

async function openFiles(page: Page): Promise<Locator> {
  await page.getByRole("banner").getByRole("button", { name: "Files" }).click();
  const files = page.getByRole("dialog", { name: "Files" });
  await expect(files).toBeVisible();
  return files;
}

function rows(files: Locator): Locator {
  return files.getByRole("list", { name: "Entries" }).getByRole("button");
}

function directoryInHeader(page: Page, directory: string): Locator {
  return page.getByRole("banner").getByLabel(`Directory ${directory}`, { exact: true });
}
