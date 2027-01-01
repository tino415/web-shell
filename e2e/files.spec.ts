import type { Locator, Page } from "@playwright/test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  block,
  composer,
  edgesOf,
  expect,
  output,
  runLine,
  screenshot,
  status,
  tap,
  test,
} from "./support";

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
  await keepFromTheEditor(shell, "a.xml", "b.xml");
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

test("two files of one ending are read and put on the line", async ({ shell }) => {
  await inAFolderWith(shell, "a.xml", "b.xml", "c.log");
  const invoice = `printf '<invoice>\\n  <total>%s</total>\\n</invoice>\\n' 120 > a.xml`;
  await expect(status(await runLine(shell, invoice)).getByLabel("exit 0")).toBeVisible();
  await keepFromTheEditor(shell, "a.xml", "b.xml");
  const files = await openFiles(shell);
  await files.getByRole("button", { name: ".xml 2", exact: true }).click();
  await expect(rows(files)).toHaveCount(2);
  await files.getByRole("button", { name: "a.xml, file", exact: true }).click();
  const text = files.getByRole("region", { name: "Text of the file" });
  await expect(text).toContainText("<total>120</total>");
  await screenshot(shell, "files-view");
  await files.getByRole("button", { name: "Next file" }).click();
  await expect(text).toHaveText("one");
  await files.getByRole("button", { name: "Add path" }).click();
  await files.getByRole("button", { name: "Back to the folder" }).click();
  await files.getByRole("button", { name: "Add a.xml", exact: true }).click();
  await files.getByRole("button", { name: "Done" }).click();
  await expect(files).toBeHidden();
  await expect(commandLineOf(shell)).toHaveValue("b.xml a.xml");
});

test("on a phone the buttons of Files lie under what it shows", async ({ shell, isMobile }) => {
  test.skip(!isMobile, "a wide screen keeps them on top");
  await inAFolderWith(shell, "a.xml", "b.xml", "c.xml");
  await keepFromTheEditor(shell, "a.xml", "b.xml", "c.xml");
  const files = await openFiles(shell);
  await expect(rows(files)).toHaveCount(3);
  const close = files.getByRole("button", { name: "Close files" });
  const list = files.getByRole("list", { name: "Entries" });
  const entries = await edgesOf(list);
  const wayUp = files.getByRole("navigation");
  expect((await edgesOf(wayUp)).top).toBeCloseTo(entries.bottom, 0);
  expect((await edgesOf(list.getByRole("listitem").last())).bottom).toBeCloseTo(entries.bottom, 0);
  expect((await edgesOf(close)).top).toBeGreaterThanOrEqual((await edgesOf(wayUp)).bottom);
  await screenshot(shell, "files-three-entries");

  await rows(files).first().click();
  const text = files.getByRole("region", { name: "Text of the file" });
  await expect(text).toHaveText("one");
  expect((await edgesOf(close)).top).toBeGreaterThanOrEqual((await edgesOf(text)).bottom);
  await screenshot(shell, "files-view-short");
  await close.click();
});

test("on a phone the endings lie under the entries, and a file added moves no row", async ({
  shell,
  isMobile,
}) => {
  test.skip(!isMobile, "a wide screen lists from the top");
  await inAFolderWith(shell, "a.xml", "b.txt", "c.xml");
  const files = await openFiles(shell);
  await expect(rows(files)).toHaveCount(3);
  const endings = files.getByRole("group", { name: "Files ending in" });
  const list = files.getByRole("list", { name: "Entries" });
  expect((await edgesOf(endings)).top).toBeGreaterThanOrEqual((await edgesOf(list)).bottom);

  const placeOfB = () => edgesOf(files.getByRole("button", { name: "b.txt, file", exact: true }));
  const before = await placeOfB();
  await files.getByRole("button", { name: "Add a.xml", exact: true }).click();
  await expect(files.getByRole("button", { name: "Done" })).toBeVisible();
  await expect(files.getByRole("status").filter({ hasText: "1 path added" })).toBeAttached();
  expect(await placeOfB()).toEqual(before);
  await screenshot(shell, "files-added-on-a-phone");

  await files.getByRole("button", { name: "Filter by name" }).click();
  await files.getByRole("button", { name: "Done" }).click();
  await expect(files).toBeHidden();
  await expect(commandLineOf(shell)).toHaveValue("a.xml");
});

test("a long file name leaves room for the text on a low screen", async ({ shell }) => {
  await inAFolderWith(shell, "n".repeat(255));
  await keepFromTheEditor(shell, "n".repeat(255));
  const files = await openFiles(shell);
  await shell.setViewportSize({ width: 360, height: 360 });
  await rows(files).nth(0).click();
  await expect(files.getByText("one", { exact: true })).toBeInViewport({ ratio: 1 });
  await files.getByRole("button", { name: "Close files" }).click();
});

test("the name filter leaves room for the list on a low screen", async ({ shell }) => {
  await inAFolderWith(shell, "report-1.xml", "report-2.xml", "report-3.log", "notes.txt");
  const files = await openFiles(shell);
  await files.getByRole("button", { name: "Filter by name" }).click();
  const field = files.getByRole("searchbox", { name: "Part of a name" });
  await expect(field).toBeFocused();
  await field.fill("REPORT");
  await expect(rows(files)).toHaveCount(3);
  await screenshot(shell, "files-filter");

  await shell.setViewportSize({ width: shell.viewportSize()?.width ?? 412, height: 360 });
  await expect(files.getByRole("navigation", { name: "Folder" })).toBeHidden();
  await expect(field).toBeInViewport({ ratio: 1 });
  for (const row of await rows(files).all()) await expect(row).toBeInViewport({ ratio: 1 });
  await field.press("Escape");
  await expect(rows(files)).toHaveCount(4);
  await files.getByRole("button", { name: "Close files" }).click();
});

test("Places goes back to a folder used before", async ({ shell }) => {
  await inAFolderWith(shell, "exports/a.xml");
  const files = await openFiles(shell);
  await files.getByRole("button", { name: "exports, folder" }).click();
  await expect(rows(files)).toHaveCount(1);
  await files.getByRole("button", { name: "Close files" }).click();
  await openFiles(shell);
  await files.getByRole("button", { name: "Places" }).click();
  const places = files.getByRole("list", { name: "Places" });
  await expect(places.getByRole("button", { name: "This session's folder" })).toBeVisible();
  await screenshot(shell, "files-places");
  await places.getByRole("button", { name: /^exports/ }).click();
  await expect(rows(files).nth(0)).toHaveAccessibleName("a.xml, file");
  await files.getByRole("button", { name: "Close files" }).click();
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

test("a new folder is made by a line in the shell and marked in the list", async ({ shell }) => {
  await inAFolderWith(shell, "todo.txt");
  const folder = await folderOfTheShell(shell);
  const files = await openFiles(shell);
  await tap(files.getByRole("button", { name: "New folder" }));
  const name = files.getByRole("textbox", { name: "Name of the folder" });
  await expect(name).toBeFocused();
  await name.fill("todo.txt");
  await expect(files.getByRole("button", { name: "Make folder" })).toBeDisabled();
  await expect(
    files.getByText("“todo.txt” is already here. Nothing is overwritten."),
  ).toBeVisible();
  await name.fill("old notes ");
  await screenshot(shell, "files-new-folder");
  await tap(files.getByRole("button", { name: "Make folder" }));

  const made = files.getByRole("button", { name: "old notes, folder", exact: true });
  await expect(made).toBeFocused();
  await expect(rows(files)).toHaveCount(2);
  await screenshot(shell, "files-made");
  await tap(files.getByRole("button", { name: "Close files" }));
  await expect(lineOf(shell, `mkdir -- '${folder}/old notes'`)).toBeVisible();
});

test("a file with unsaved text is renamed, and Save writes only the new name", async ({
  shell,
}) => {
  await inAFolderWith(shell, "notes.md", "todo.txt");
  const folder = await folderOfTheShell(shell);
  await writeUnsaved(shell, "notes.md", "unsaved ");
  const files = await openFiles(shell);
  await tap(files.getByRole("button", { name: "More for notes.md" }));
  await screenshot(shell, "files-panel");
  await tap(files.getByRole("button", { name: "Rename" }));
  const name = files.getByRole("textbox", { name: "New name" });
  await expect(name).toBeFocused();
  await expect(name).toHaveValue("notes.md");
  await name.fill("todo.txt");
  await screenshot(shell, "files-rename-taken");
  await name.fill("ideas.md");
  await screenshot(shell, "files-rename");
  await tap(files.getByRole("button", { name: "Rename" }));
  const renamed = files.getByRole("button", { name: "ideas.md, file", exact: true });
  await expect(renamed).toBeFocused();
  await expect(rows(files)).toHaveCount(2);
  await screenshot(shell, "files-renamed");
  expect(readFileSync(join(folder, "ideas.md"), "utf8")).toBe("one\n");
  await tap(files.getByRole("button", { name: "Close files" }));

  await expect(textOf(shell)).toHaveText("unsaved one");
  await save(shell);
  await expect(echo(shell)).toHaveText(`Wrote ${folder}/ideas.md`);
  expect(readFileSync(join(folder, "ideas.md"), "utf8")).toBe("unsaved one\n");
  expect(readdirSync(folder).sort()).toEqual(["ideas.md", "todo.txt"]);
});

test("a rename to a hidden name that is there is refused, and both keep their text", async ({
  shell,
}) => {
  await inAFolderWith(shell, "notes.md", ".env");
  const folder = await folderOfTheShell(shell);
  await expect(status(await runLine(shell, "echo two > .env")).getByLabel("exit 0")).toBeVisible();
  const files = await openFiles(shell);
  await expect(rows(files)).toHaveCount(1);
  await tap(files.getByRole("button", { name: "More for notes.md" }));
  await tap(files.getByRole("button", { name: "Rename" }));
  await files.getByRole("textbox", { name: "New name" }).fill(".env");
  await expect(
    files.getByText("“.env” is already here, among the hidden ones. Nothing is overwritten."),
  ).toBeVisible();
  await expect(files.getByRole("button", { name: "Rename" })).toBeDisabled();
  await tap(files.getByRole("button", { name: "Cancel" }));
  await expect(files.getByRole("button", { name: "More for notes.md" })).toBeFocused();
  await tap(files.getByRole("button", { name: "Close files" }));
  expect(readFileSync(join(folder, "notes.md"), "utf8")).toBe("one\n");
  expect(readFileSync(join(folder, ".env"), "utf8")).toBe("two\n");
});

test("the new name, its reason and both buttons are in view over a phone's keyboard", async ({
  shell,
}) => {
  await inAFolderWith(shell, "notes.md", "todo.txt");
  const files = await openFiles(shell);
  await tap(files.getByRole("button", { name: "More for notes.md" }));
  await tap(files.getByRole("button", { name: "Rename" }));
  const name = files.getByRole("textbox", { name: "New name" });
  await name.fill("todo.txt");
  await shell.setViewportSize({ width: 740, height: 160 });
  for (const part of [
    name,
    files.getByText("“todo.txt” is already here. Nothing is overwritten."),
    files.getByRole("button", { name: "Cancel" }),
    files.getByRole("button", { name: "Rename" }),
  ]) {
    await expect(part).toBeInViewport({ ratio: 1 });
  }
  await screenshot(shell, "files-rename-low");
  await tap(files.getByRole("button", { name: "Cancel" }));
  await tap(files.getByRole("button", { name: "Close files" }));
});

for (const [where, size] of [
  ["this screen", undefined],
  ["a tablet", { width: 820, height: 1180 }],
] as const) {
  test(`a folder is made, a file renamed and a folder deleted by taps on ${where}`, async ({
    shell,
  }) => {
    if (size) await shell.setViewportSize(size);
    const shown = (name: string) => screenshot(shell, size ? `tablet-${name}` : name);
    await inAFolderWith(shell, "notes.md", "build/a.js", "build/maps/b.js");
    const folder = await folderOfTheShell(shell);
    const files = await openFiles(shell);
    const button = (name: string) => files.getByRole("button", { name, exact: true });

    await tap(button("New folder"));
    await files.getByRole("textbox", { name: "Name of the folder" }).fill("docs");
    await tap(button("Make folder"));
    await expect(button("docs, folder")).toBeFocused();
    await expect(rows(files)).toHaveCount(3);

    await tap(button("More for notes.md"));
    await shown("files-panel");
    await tap(button("Rename"));
    await files.getByRole("textbox", { name: "New name" }).fill("ideas.md");
    await shown("files-rename");
    await tap(button("Rename"));
    await expect(button("ideas.md, file")).toBeFocused();
    await expect(button("notes.md, file")).toHaveCount(0);
    await shown("files-marked");

    await tap(button("More for build"));
    await tap(button("Delete…"));
    await expect(files.getByRole("group")).toContainText("Delete the folder build?");
    await expect(files.getByText("2 files in 1 folder, 8 B.")).toBeVisible();
    await expect(files.getByText("There is no undo.")).toBeVisible();
    await expect(button("Keep it")).toBeFocused();
    await shown("files-delete");
    await tap(button("Delete folder"));
    await expect(files.getByRole("status")).toHaveText("Deleted build.");
    await expect(rows(files)).toHaveCount(2);
    await shown("files-deleted");
    expect(readdirSync(folder).sort()).toEqual(["docs", "ideas.md"]);

    await tap(button("Close files"));
    for (const line of [
      `mkdir -- ${folder}/docs`,
      `mv -nT -- ${folder}/notes.md ${folder}/ideas.md`,
      `rm -rf -- ${folder}/build`,
    ]) {
      await expect(lineOf(shell, line)).toBeVisible();
    }
  });
}

test("six taps on one spot, on the dots and on Delete…, delete nothing", async ({ shell }) => {
  const names = Array.from({ length: 5 }, (_, index) => `file-${index}.txt`);
  await inAFolderWith(shell, "build/a.js", ...names);
  const folder = await folderOfTheShell(shell);
  const files = await openFiles(shell);
  await expect(rows(files)).toHaveCount(6);
  const inTheList = files.getByRole("list", { name: "Entries" });
  const backToTheList = async () => {
    if (await files.getByRole("group").isVisible()) await shell.keyboard.press("Escape");
    await expect(rows(files)).toHaveCount(6);
  };

  for (const name of ["build", ...names]) {
    const dots = inTheList.getByRole("button", { name: `More for ${name}`, exact: true });
    await dots.scrollIntoViewIfNeeded();
    await sixTapsOnTheMiddleOf(dots);
    await backToTheList();

    await tap(dots);
    await sixTapsOnTheMiddleOf(files.getByRole("button", { name: "Delete…" }));
    await backToTheList();
  }
  expect(readdirSync(folder)).toHaveLength(6);
  await tap(files.getByRole("button", { name: "Close files" }));
  await expect(shell.getByRole("article").filter({ hasText: "rm " })).toHaveCount(0);
});

test("a file with unsaved text is deleted, and Save writes it back", async ({ shell }) => {
  await inAFolderWith(shell, "notes.md", "todo.txt");
  const folder = await folderOfTheShell(shell);
  await writeUnsaved(shell, "notes.md", "unsaved ");
  const files = await openFiles(shell);
  await tap(files.getByRole("button", { name: "More for notes.md" }));
  await tap(files.getByRole("button", { name: "Delete…" }));
  await expect(
    files.getByText(
      "It is open with unsaved text. The text stays open in the editor, and Save writes the file back.",
    ),
  ).toBeVisible();
  await screenshot(shell, "files-delete-unsaved");
  await tap(files.getByRole("button", { name: "Delete file" }));
  await expect(rows(files)).toHaveCount(1);
  expect(readdirSync(folder)).toEqual(["todo.txt"]);
  await tap(files.getByRole("button", { name: "Close files" }));

  await expect(textOf(shell)).toHaveText("unsaved one");
  await save(shell);
  await expect(echo(shell)).toHaveText(`Wrote ${folder}/notes.md`);
  expect(readFileSync(join(folder, "notes.md"), "utf8")).toBe("unsaved one\n");
});

test("a file with unsaved text is back after its folder was deleted, once Save may make it", async ({
  shell,
}) => {
  await inAFolderWith(shell, "src/main.ts", "todo.txt");
  const folder = await folderOfTheShell(shell);
  const files = await openFiles(shell);
  await tap(files.getByRole("button", { name: "src, folder", exact: true }));
  await tap(files.getByRole("button", { name: "main.ts, file", exact: true }));
  await writeInFront(shell, "// ");

  await openFiles(shell);
  await tap(files.getByRole("button", { name: "Up one folder" }));
  await tap(files.getByRole("button", { name: "More for src" }));
  await tap(files.getByRole("button", { name: "Delete…" }));
  await expect(
    files.getByText("“main.ts” has unsaved text and stays open in the editor."),
  ).toBeVisible();
  await tap(files.getByRole("button", { name: "Delete folder" }));
  await expect(rows(files)).toHaveCount(1);
  expect(readdirSync(folder)).toEqual(["todo.txt"]);
  await tap(files.getByRole("button", { name: "Close files" }));

  await save(shell);
  await expect(shell.getByTestId("minibuffer")).toContainText(
    `Make missing folder ${folder}/src? (y or n) `,
  );
  await shell.getByTestId("minibuffer-input").fill("y");
  await shell.getByTestId("minibuffer-accept").click();
  await expect(echo(shell)).toHaveText(`Wrote ${folder}/src/main.ts`);
  expect(readFileSync(join(folder, "src/main.ts"), "utf8")).toBe("// one\n");
});

test("a deleted file that is open with nothing unsaved closes", async ({ shell }) => {
  await inAFolderWith(shell, "notes.md", "todo.txt");
  const files = await openFiles(shell);
  await tap(files.getByRole("button", { name: "notes.md, file", exact: true }));
  await expect(textOf(shell)).toHaveText("one");
  await openFiles(shell);
  await tap(files.getByRole("button", { name: "More for notes.md" }));
  await tap(files.getByRole("button", { name: "Delete…" }));
  await expect(files.getByText("It is open in the editor and closes there.")).toBeVisible();
  await tap(files.getByRole("button", { name: "Delete file" }));
  await expect(rows(files)).toHaveCount(1);
  await tap(files.getByRole("button", { name: "Close files" }));
  await expect(textOf(shell)).toHaveCount(0);
});

test("a deleted link to a folder leaves what it points to", async ({ shell }) => {
  await inAFolderWith(shell, "releases/kept.txt");
  const folder = await folderOfTheShell(shell);
  const linked = await runLine(shell, "ln -s releases current");
  await expect(status(linked).getByLabel("exit 0")).toBeVisible();
  const files = await openFiles(shell);
  const link = files.getByRole("button", { name: "current, link to a folder" });
  await expect(link).toBeVisible();
  await tap(files.getByRole("button", { name: "More for current" }));
  await tap(files.getByRole("button", { name: "Delete…" }));
  await expect(files.getByText("Only the link goes. What it points to stays.")).toBeVisible();
  await screenshot(shell, "files-delete-link");
  await tap(files.getByRole("button", { name: "Delete link" }));
  await expect(files.getByRole("status")).toHaveText("Deleted current.");
  await expect(link).toHaveCount(0);
  expect(readdirSync(folder)).toEqual(["releases"]);
  expect(readFileSync(join(folder, "releases/kept.txt"), "utf8")).toBe("one\n");
  await tap(files.getByRole("button", { name: "Close files" }));
  await expect(lineOf(shell, `rm -f -- ${folder}/current`)).toBeVisible();
});

test("Recent offers a delete without a run button", async ({ shell }) => {
  await inAFolderWith(shell, "old.txt");
  const folder = await folderOfTheShell(shell);
  const files = await openFiles(shell);
  await tap(files.getByRole("button", { name: "New folder" }));
  await files.getByRole("textbox", { name: "Name of the folder" }).fill("docs");
  await tap(files.getByRole("button", { name: "Make folder" }));
  await expect(rows(files)).toHaveCount(2);
  await tap(files.getByRole("button", { name: "More for old.txt" }));
  await tap(files.getByRole("button", { name: "Delete…" }));
  await tap(files.getByRole("button", { name: "Delete file" }));
  await expect(rows(files)).toHaveCount(1);
  await tap(files.getByRole("button", { name: "Close files" }));

  const toTaps = composer(shell).getByRole("button", { name: "Keyboard", pressed: true });
  if (await toTaps.isVisible()) await tap(toTaps);
  const recent = composer(shell).getByRole("region", { name: /^Recent/ });
  const [deletes, makes] = [`rm -f -- ${folder}/old.txt`, `mkdir -- ${folder}/docs`];
  await expect(recent.getByRole("button", { name: deletes, exact: true })).toBeVisible();
  await expect(recent.getByRole("button", { name: `Run ${makes}`, exact: true })).toBeVisible();
  await expect(recent.getByRole("button", { name: `Run ${deletes}`, exact: true })).toHaveCount(0);
  await screenshot(shell, "files-recent");
});

async function sixTapsOnTheMiddleOf(at: Locator): Promise<void> {
  const { x, y, width, height } = (await at.boundingBox())!;
  const page = at.page();
  const [middle, center] = [x + width / 2, y + height / 2];
  for (let taps = 0; taps < 6; taps++) {
    if (test.info().project.use.hasTouch) await page.touchscreen.tap(middle, center);
    else await page.mouse.click(middle, center);
    await page.waitForTimeout(taps % 2 === 0 ? 50 : 200);
  }
}

async function writeUnsaved(page: Page, name: string, text: string): Promise<void> {
  const files = await openFiles(page);
  await tap(files.getByRole("button", { name: `${name}, file`, exact: true }));
  await writeInFront(page, text);
}

async function writeInFront(page: Page, text: string): Promise<void> {
  await textOf(page).click();
  await page.keyboard.press("Control+p");
  await page.keyboard.press("Control+a");
  await page.keyboard.type(text);
}

async function save(page: Page): Promise<void> {
  await page.locator('[data-command="save-buffer"]').click();
}

function textOf(page: Page): Locator {
  return page.getByTestId("text-view").locator(".cm-content");
}

function echo(page: Page): Locator {
  return page.getByTestId("echo-area");
}

async function folderOfTheShell(page: Page): Promise<string> {
  const label = page.getByRole("banner").getByLabel(/^Directory /);
  return ((await label.getAttribute("aria-label")) ?? "").replace("Directory ", "");
}

function lineOf(page: Page, line: string): Locator {
  return status(block(page, line)).getByLabel("exit 0");
}

async function inAFolderWith(page: Page, ...names: string[]): Promise<void> {
  const quoted = names.map((name) => `$'${name.replaceAll("\n", "\\n")}'`);
  const made = quoted.map((name) => `mkdir -p "$(dirname ${name})" && echo one > ${name}`);
  const ran = await runLine(page, ['cd "$(mktemp -d)"', ...made].join(" && "));
  await expect(status(ran).getByLabel("exit 0")).toBeVisible();
  await expect(page.getByRole("banner").getByLabel(/^Directory \/tmp\/tmp\./)).toBeVisible();
}

async function keepFromTheEditor(page: Page, ...names: string[]): Promise<void> {
  const rewritten = names.map(
    (name) => `iconv -t utf-16 ${name} > /tmp/utf16 && cp /tmp/utf16 ${name}`,
  );
  const ran = await runLine(page, rewritten.join(" && "));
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
