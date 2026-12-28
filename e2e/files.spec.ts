import type { Locator, Page } from "@playwright/test";
import { block, composer, expect, output, runLine, screenshot, status, test } from "./support";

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
  await files.getByRole("button", { name: "Add two words.txt" }).click();
  await screenshot(shell, "files-added");
  await files.getByRole("button", { name: "Done" }).click();
  await expect(files).toBeHidden();
  await expect(composer(shell).getByRole("combobox", { name: "Command line" })).toHaveValue(
    "'/tmp/files-walk/two words.txt'",
  );
  const cleared = await runLine(shell, "cd && rm -rf /tmp/files-walk");
  await expect(status(cleared).getByLabel("exit 0")).toBeVisible();
});

test("a file is read, and Escape goes back to the list before it closes the sheet", async ({
  shell,
}) => {
  await inAFolderWith(shell, "a.xml", "b.xml");
  const files = await openFiles(shell);
  await files.getByRole("button", { name: "a.xml, file", exact: true }).click();
  const text = files.getByRole("region", { name: "Text of the file" });
  await expect(text).toHaveText("one");
  await expect(text).toBeFocused();
  await expect(rows(files)).toHaveCount(0);
  await shell.keyboard.press("Escape");
  await expect(rows(files)).toHaveCount(2);
  await expect(rows(files).nth(0)).toBeFocused();
  await shell.keyboard.press("Escape");
  await expect(files).toBeHidden();
});

test("a tap outside the sheet closes it and a tap inside does not", async ({ shell }) => {
  const files = await openFiles(shell);
  await files.getByRole("heading", { name: "Files" }).click();
  await expect(files).toBeVisible();
  await shell.mouse.click(20, 20);
  await expect(files).toBeHidden();
});

test("a file goes in where the cursor is, and after text still being written", async ({
  shell,
}) => {
  await inAFolderWith(shell, "source.txt");
  const commandLine = commandLineOf(shell);
  await commandLine.fill("cp destination");
  await commandLine.evaluate((field: HTMLInputElement) => field.setSelectionRange(2, 2));
  await pickFile(shell, "source.txt");
  await expect(commandLine).toHaveValue("cp source.txt destination");

  await commandLine.fill("echo ");
  await composer(shell).getByRole("button", { name: "Keyboard", pressed: true }).click();
  await composer(shell).getByRole("button", { name: "Text", exact: true }).click();
  const text = composer(shell).getByRole("textbox", { name: "Text", exact: true });
  await text.fill("to copy:");
  await pickFile(shell, "source.txt");
  await expect(text).toBeHidden();
  await composer(shell).getByRole("button", { name: "Run", exact: true }).click();
  await expect(output(block(shell, "echo 'to copy:' source.txt"))).toHaveText(
    "to copy: source.txt",
  );
});

test("a new name being written for a chip is kept when a file is added", async ({ shell }) => {
  await inAFolderWith(shell, "source.txt");
  await commandLineOf(shell).fill("echo draft ");
  await composer(shell).getByRole("button", { name: "Keyboard", pressed: true }).click();
  await composer(shell)
    .getByRole("button", { name: /^draft, / })
    .click();
  await composer(shell).getByRole("button", { name: "Edit", exact: true }).click();
  await composer(shell).getByRole("textbox", { name: "New text" }).fill("final");
  await pickFile(shell, "source.txt");
  await composer(shell).getByRole("button", { name: "Run", exact: true }).click();
  await expect(output(block(shell, "echo final source.txt"))).toHaveText("final source.txt");
});

test("a line that ends in a backslash takes no file", async ({ shell }) => {
  await inAFolderWith(shell, "second.txt");
  const commandLine = commandLineOf(shell);
  await commandLine.fill("cat first\\");
  const files = await openFiles(shell);
  await files.getByRole("button", { name: "Add second.txt" }).click();
  await expect(files).toBeHidden();
  await expect(
    shell.getByRole("status").filter({ hasText: "Could not add the path" }),
  ).toBeVisible();
  await expect(commandLine).toHaveValue("cat first\\");
});

test("a file name with a line break survives an edit of the line", async ({ shell }) => {
  await inAFolderWith(shell, "two\nlines");
  await commandLineOf(shell).fill("cat ");
  await pickFile(shell, "two lines");
  const commandLine = commandLineOf(shell);
  await commandLine.press("End");
  await commandLine.pressSequentially(" | wc -c");
  await composer(shell).getByRole("button", { name: "Run" }).click();
  const ran = block(shell, "cat $'two\\nlines' | wc -c");
  await expect(output(ran)).toHaveText(/^\s*4$/);
});

test("spaces that differ show in the names of files and folders", async ({ shell }) => {
  await inAFolderWith(shell, "a b", "a  b", "a b ", " folder/x");
  const files = await openFiles(shell);
  await expect(rows(files)).toHaveCount(4);
  await screenshot(shell, "files-spaces");
  await rows(files).nth(0).click();
  await expect(files.locator("[aria-current=true] .space")).toHaveCount(1);
  await screenshot(shell, "files-spaces-crumb");
  await files.getByRole("button", { name: "Close files" }).click();
});

async function inAFolderWith(page: Page, ...names: string[]): Promise<void> {
  const quoted = names.map((name) => `$'${name.replaceAll("\n", "\\n")}'`);
  const made = quoted.map((name) => `mkdir -p "$(dirname ${name})" && echo one > ${name}`);
  const ran = await runLine(page, ['cd "$(mktemp -d)"', ...made].join(" && "));
  await expect(status(ran).getByLabel("exit 0")).toBeVisible();
}

async function pickFile(page: Page, name: string): Promise<void> {
  const files = await openFiles(page);
  await files.getByRole("button", { name: `Add ${name}`, exact: true }).click();
  await files.getByRole("button", { name: "Done" }).click();
  await expect(files).toBeHidden();
}

function commandLineOf(page: Page): Locator {
  return composer(page).getByRole("combobox", { name: "Command line" });
}

async function openFiles(page: Page): Promise<Locator> {
  await page.getByRole("banner").getByRole("button", { name: "Files" }).click();
  const files = page.getByRole("dialog", { name: "Files" });
  await expect(files).toBeVisible();
  return files;
}

function rows(files: Locator): Locator {
  return files.getByRole("list", { name: "Entries" }).getByRole("button", {
    name: /, (folder|file)$/,
  });
}

function directoryInHeader(page: Page, directory: string): Locator {
  return page.getByRole("banner").getByLabel(`Directory ${directory}`, { exact: true });
}
