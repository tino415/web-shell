import type { Locator, Page } from "@playwright/test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  block,
  chooseFromTheMenu,
  closeEverySession,
  edgesOf,
  expect,
  output,
  runLine,
  screenshot,
  status,
  tap,
  test,
} from "./support";

let folder: string;

test.beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "manage-"));
  for (const name of ["app/build/out", "app/src", "docs"])
    mkdirSync(join(folder, name), { recursive: true });
  for (const name of ["app/build/a.js", "app/build/out/b.js", "app/src/main.c"]) write(name);
  for (const name of ["README.md", "notes.txt", "run.sh", "todo.txt"]) write(`app/${name}`);
});

test.afterEach(() => rmSync(folder, { recursive: true, force: true }));

test("marked entries move to the folder one walks to, and carry the stripe there", async ({
  shell,
}) => {
  const files = await manageFilesOf(shell, "app");
  await screenshot(shell, "manage-browse");
  await mark(files, "build", "notes.txt", "todo.txt");
  await expect(files.getByText("3 marked")).toBeVisible();
  await screenshot(shell, "manage-marked");
  await tap(action(files, "Move"));
  await expect(files.getByText(`Moving 3 entries from ${folder}/app`)).toBeVisible();
  await expect(files.getByRole("status")).toHaveText("They are in this folder already.");
  await expect(action(files, "Move here")).toBeDisabled();
  await walkToDocs(files);
  await screenshot(shell, "manage-carry");

  await tapTheMiddleOf(action(files, "Move here"), 3);

  await expect(files.getByRole("status")).toHaveText(`Moved 3 entries to ${folder}/docs.`);
  await expect(rows(files)).toHaveCount(3);
  await expect(files.locator(".item.marked")).toHaveCount(3);
  await expect(action(files, "Hidden")).toBeVisible();
  await screenshot(shell, "manage-moved");
  expect(namesIn("docs")).toEqual(["build", "notes.txt", "todo.txt"]);
  expect(namesIn("app")).toEqual(["README.md", "run.sh", "src"]);
  expect(readFileSync(join(folder, "docs/build/out/b.js"), "utf8")).toBe("app/build/out/b.js\n");

  await tap(files.getByRole("button", { name: "Up one folder" }));
  await tap(row(files, "app, folder"));
  await expect(rows(files)).toHaveCount(3);
  await chooseFromTheMenu(shell, "Show buffers");
  await tap(shell.getByRole("option", { name: /^\*shell\*/ }).first());
  await expect(shell.getByRole("article", { name: /^mv / })).toHaveCount(1);
});

test("marked entries are copied, and both folders hold them", async ({ shell }) => {
  const files = await manageFilesOf(shell, "app");
  await mark(files, "build", "notes.txt");
  await tap(action(files, "Copy"));
  await walkToDocs(files);
  await tap(action(files, "Copy here"));
  await expect(files.getByRole("status")).toHaveText(`Copied 2 entries to ${folder}/docs.`);
  await expect(rows(files)).toHaveCount(2);
  await expect(files.locator(".item.marked")).toHaveCount(2);
  expect(namesIn("docs")).toEqual(["build", "notes.txt"]);
  expect(namesIn("app")).toContain("build");
  expect(readFileSync(join(folder, "app/build/a.js"), "utf8")).toBe("app/build/a.js\n");
  expect(readFileSync(join(folder, "docs/build/a.js"), "utf8")).toBe("app/build/a.js\n");
});

test("a folder that has one of the names takes none of them", async ({ shell }) => {
  writeFileSync(join(folder, "docs", "notes.txt"), "the other notes\n");
  const files = await manageFilesOf(shell, "app");
  await mark(files, "notes.txt", "todo.txt");
  await tap(action(files, "Move"));
  await walkToDocs(files);
  await expect(files.getByRole("status")).toHaveText(
    "“notes.txt” is already here. Nothing is overwritten.",
  );
  await expect(action(files, "Move here")).toBeDisabled();
  await screenshot(shell, "manage-taken");
  await tapTheMiddleOf(action(files, "Move here"), 1);
  expect(readFileSync(join(folder, "docs", "notes.txt"), "utf8")).toBe("the other notes\n");
  expect(namesIn("app")).toContain("todo.txt");

  await tap(action(files, "Cancel"));
  await expect(files.getByText("2 marked")).toBeVisible();
  await expect(rows(files)).toHaveCount(6);
});

test("a name taken after the folder was read refuses the tap", async ({ shell }) => {
  const files = await manageFilesOf(shell, "app");
  await mark(files, "notes.txt", "todo.txt");
  await tap(action(files, "Move"));
  await walkToDocs(files);
  writeFileSync(join(folder, "docs", "notes.txt"), "the other notes\n");
  await tap(action(files, "Move here"));
  await expect(
    files.getByRole("heading", { name: "“notes.txt” is already here. Nothing is overwritten." }),
  ).toBeVisible();
  expect(readFileSync(join(folder, "docs", "notes.txt"), "utf8")).toBe("the other notes\n");
  expect(namesIn("app")).toEqual(expect.arrayContaining(["notes.txt", "todo.txt"]));
});

test("a file and a folder go together, once the question is answered", async ({ shell }) => {
  const files = await manageFilesOf(shell, "app");
  await mark(files, "build", "notes.txt");
  await tap(action(files, "Delete…"));
  const question = files.getByRole("group", { name: "Delete 2 entries?" });
  await expect(question).toContainText(`in ${folder}/app`);
  await expect(question.getByRole("listitem")).toHaveText(["build", "notes.txt"]);
  await expect(question).toContainText("The folder holds 2 files in 1 folder, 34 B.");
  await expect(question).toContainText("There is no undo.");
  await tap(question.getByRole("button", { name: "Delete 2 entries" }));
  await expect(files.getByRole("status")).toHaveText("Deleted 2 entries.");
  await expect(rows(files)).toHaveCount(4);
  expect(namesIn("app")).toEqual(["README.md", "run.sh", "src", "todo.txt"]);

  await chooseFromTheMenu(shell, "Show buffers");
  await tap(shell.getByRole("option", { name: /^\*shell\*/ }).first());
  const line = `rm -f -- ${folder}/app/notes.txt; rm -rf -- ${folder}/app/build`;
  await expect(status(block(shell, line)).getByLabel("exit 0")).toBeVisible();
  await expect(shell.getByRole("article", { name: /^rm / })).toHaveCount(1);
});

test("of a link only the link goes, and the question says so", async ({ shell }) => {
  symlinkSync(join(folder, "docs"), join(folder, "app", "current"));
  write("docs/kept.txt");
  const files = await manageFilesOf(shell, "app");
  await mark(files, "current", "notes.txt");
  await tap(action(files, "Delete…"));
  const question = files.getByRole("group", { name: "Delete 2 entries?" });
  await expect(question).toContainText("Of “current” only the link goes. What it points to stays.");
  await tap(question.getByRole("button", { name: "Delete 2 entries" }));
  await expect(files.getByRole("status")).toHaveText("Deleted 2 entries.");
  expect(namesIn("app")).not.toContain("current");
  expect(namesIn("docs")).toEqual(["kept.txt"]);
});

test("an entry that a move leaves behind is named, and marked after Close", async ({ shell }) => {
  const files = await manageFilesOf(
    shell,
    "app",
    'mv() { command mv "${@:1:$#-1}"; echo "mv: the last one is not for me" >&2; }',
  );
  await mark(files, "build", "notes.txt", "todo.txt");
  await tap(action(files, "Move"));
  await walkToDocs(files);
  await tap(action(files, "Move here"));
  const report = files.getByRole("group", { name: "Moved 2 of 3." });
  await expect(report).toContainText(`todo.txt is still in ${folder}/app.`);
  await expect(report).toContainText("The shell says why.");
  await screenshot(shell, "manage-partial");
  await tap(report.getByRole("button", { name: "Close" }));
  await expect(files.getByText("1 marked")).toBeVisible();
  await expect(check(files, "todo.txt")).toBeChecked();
  expect(namesIn("docs")).toEqual(["build", "notes.txt"]);
  expect(namesIn("app")).toContain("todo.txt");
});

test("the report leads to the block that says why", async ({ shell }) => {
  const files = await manageFilesOf(shell, "app", 'rm() { echo "rm: not today" >&2; return 1; }');
  await mark(files, "notes.txt", "todo.txt");
  await tap(action(files, "Delete…"));
  await tap(files.getByRole("button", { name: "Delete 2 entries" }));
  const report = files.getByRole("group", { name: "Nothing was deleted." });
  await expect(report).toContainText("notes.txt is still here.");
  await tap(report.getByRole("button", { name: "Show it" }));
  const line = `rm -f -- ${folder}/app/notes.txt ${folder}/app/todo.txt`;
  await expect(output(block(shell, line))).toContainText("rm: not today");
  await chooseFromTheMenu(shell, "Manage files");
  await expect(files.getByText("2 marked")).toBeVisible();
});

test("a file with unsaved text follows its folder, and Save writes it there", async ({ shell }) => {
  const files = await manageFilesOf(shell, "app");
  await tap(row(files, "build, folder"));
  await tap(row(files, "a.js, file"));
  await textOf(shell).click();
  await shell.keyboard.press("Control+p");
  await shell.keyboard.press("Control+a");
  await shell.keyboard.type("unsaved ");
  await expect(textOf(shell)).toHaveText("unsaved app/build/a.js");

  await chooseFromTheMenu(shell, "Manage files");
  await tap(files.getByRole("button", { name: "Up one folder" }));
  await mark(files, "build", "notes.txt");
  await tap(action(files, "Move"));
  await walkToDocs(files);
  await tap(action(files, "Move here"));
  await expect(files.getByRole("status")).toHaveText(`Moved 2 entries to ${folder}/docs.`);

  await chooseFromTheMenu(shell, "Show buffers");
  await tap(shell.getByRole("option", { name: /^a\.js/ }));
  await expect(textOf(shell)).toHaveText("unsaved app/build/a.js");
  await tap(shell.locator('[data-command="save"]'));
  await expect(shell.getByTestId("echo-area")).toHaveText(`Wrote ${folder}/docs/build/a.js`);
  expect(readFileSync(join(folder, "docs/build/a.js"), "utf8")).toBe("unsaved app/build/a.js\n");
  expect(existsSync(join(folder, "app/build"))).toBe(false);
});

test("a tap on a text file opens the editor, and the buffer stays in Buffers", async ({
  shell,
}) => {
  const files = await manageFilesOf(shell, "app");
  await tap(row(files, "notes.txt, file"));
  await expect(textOf(shell)).toHaveText("app/notes.txt");
  await chooseFromTheMenu(shell, "Show buffers");
  await tap(shell.getByRole("option", { name: /^\*files\* / }));
  await expect(rows(files)).toHaveCount(6);
});

test("Rename and New folder take a name, and Enter gives it", async ({ shell }) => {
  const files = await manageFilesOf(shell, "app");
  await mark(files, "notes.txt");
  await tap(action(files, "Rename"));
  await files.getByRole("textbox").fill("ideas.txt");
  await shell.keyboard.press("Enter");
  await expect(row(files, "ideas.txt, file")).toBeVisible();
  await expect(files.locator(".item.marked")).toHaveCount(1);
  await tap(files.getByRole("button", { name: "New folder" }));
  await files.getByRole("textbox").fill("drafts");
  await shell.keyboard.press("Enter");
  await expect(row(files, "drafts, folder")).toBeVisible();
  expect(namesIn("app")).toEqual(
    ["README.md", "build", "drafts", "ideas.txt", "run.sh", "src", "todo.txt"].sort(),
  );
});

test("the sheet's button opens its folder with nothing marked, and the menu row what is there", async ({
  shell,
}) => {
  const files = await manageFilesOf(shell, "app");
  await mark(files, "notes.txt", "todo.txt");
  await chooseFromTheMenu(shell, "Show buffers");
  await chooseFromTheMenu(shell, "Manage files");
  await expect(files.getByText("2 marked")).toBeVisible();
  await expect(check(files, "notes.txt")).toBeChecked();

  const sheet = await openTheSheet(shell);
  await screenshot(shell, "manage-sheet");
  await tap(sheet.getByRole("button", { name: "Manage files" }));
  await expect(sheet).toBeHidden();
  await expect(action(files, "Hidden")).toBeVisible();
  await expect(rows(files)).toHaveCount(6);
  await expect(files.getByRole("checkbox", { checked: true })).toHaveCount(0);
});

test("the C-x sheet of the key row opens the buffer", async ({ shell }) => {
  const files = await manageFilesOf(shell, "app");
  await tap(row(files, "notes.txt, file"));
  await expect(textOf(shell)).toBeVisible();
  await tap(shell.getByTestId("key-row").locator('[data-key="C-x"]'));
  await tap(shell.getByTestId("prefix-sheet").getByRole("button", { name: /Manage files/ }));
  await expect(rows(files)).toHaveCount(6);
});

test("without a shell the buffer only looks, and Start shell brings the checks", async ({
  shell,
}) => {
  const files = await manageFilesOf(shell, "app");
  await closeEverySession(shell);
  await expect(files.getByRole("status")).toHaveText(/^Changes need a shell on .+\.$/);
  await expect(files.getByRole("checkbox")).toHaveCount(0);
  await screenshot(shell, "manage-noshell");
  await tap(files.getByRole("button", { name: "Start shell" }));
  await expect(files.getByRole("checkbox")).toHaveCount(6);
  await expect(files.getByRole("status")).toBeEmpty();
});

test("a folder that a shell is in has a lock that says why", async ({ shell }) => {
  const files = await manageFilesOf(shell, "app");
  await tap(files.getByRole("button", { name: "Up one folder" }));
  await expect(check(files, "app")).toHaveCount(0);
  await tap(files.getByRole("button", { name: "Why app cannot be changed" }));
  await expect(files.getByRole("status")).toHaveText(
    "A shell is in this folder. Leave it with cd first.",
  );
  await screenshot(shell, "manage-lock");
});

test("the filter and an ending narrow the list, and All marks only what they let through", async ({
  shell,
}) => {
  const files = await manageFilesOf(shell, "app");
  await tap(action(files, "Filter"));
  await files.getByRole("searchbox").fill("o");
  await tap(files.getByRole("button", { name: /^\.txt/ }));
  await screenshot(shell, "manage-filter");
  await mark(files, "notes.txt");
  await tap(files.getByRole("button", { name: "All", exact: true }));
  await expect(files.getByText("2 marked")).toBeVisible();
  await expect(check(files, "todo.txt")).toBeChecked();
});

test.describe("on a phone", () => {
  test.skip(({ isMobile }) => !isMobile, "the places are the phone's");

  test("six taps on the spot of Delete… delete nothing, and the three stay marked", async ({
    shell,
  }) => {
    const files = await manageFilesOf(shell, "app");
    await mark(files, "build", "notes.txt", "todo.txt");
    const before = await middleOf(action(files, "Delete…"));
    await tap(action(files, "Delete…"));
    const keep = files.getByRole("button", { name: "Keep them" });
    await expect(files.getByText(/^The folder holds/)).toBeVisible();
    await screenshot(shell, "manage-delete");
    expect(await liesUnder(keep, before)).toBe(true);
    await tap(keep);

    await tapTheMiddleOf(action(files, "Delete…"), 6);
    await expect(files.getByText("3 marked")).toBeVisible();
    expect(namesIn("app")).toHaveLength(6);
  });

  test("a second tap on Move lands on Cancel, and the marks stay", async ({ shell }) => {
    const files = await manageFilesOf(shell, "app");
    await mark(files, "notes.txt", "todo.txt");
    const before = await middleOf(action(files, "Move"));
    await tap(action(files, "Move"));
    expect(await liesUnder(action(files, "Cancel"), before)).toBe(true);
    await tap(action(files, "Cancel"));
    await expect(files.getByText("2 marked")).toBeVisible();
    await tapTheMiddleOf(action(files, "Move"), 2);
    await expect(files.getByText("2 marked")).toBeVisible();
    await expect(action(files, "Move")).toBeVisible();
  });

  test("Rename is off while two are marked", async ({ shell }) => {
    const files = await manageFilesOf(shell, "app");
    await mark(files, "notes.txt");
    await expect(action(files, "Rename")).toBeEnabled();
    await mark(files, "todo.txt");
    await expect(action(files, "Rename")).toBeDisabled();
  });

  test("the row of an entry's panel marks it, out of reach of a second tap on the dots", async ({
    shell,
  }) => {
    await goTo(shell, "app");
    const sheet = await openTheSheet(shell);
    const dots = sheet.getByRole("button", { name: "More for notes.txt" });
    const before = await middleOf(dots);
    await tap(dots);
    const onward = sheet.getByRole("button", { name: "Move, copy or mark more…" });
    await expect(onward).toBeVisible();
    await screenshot(shell, "manage-sheet-more");
    expect(await liesUnder(onward, before)).toBe(false);
    await tap(onward);
    await expect(sheet).toBeHidden();
    await expect(buffer(shell).getByText("1 marked")).toBeVisible();
    await expect(check(buffer(shell), "notes.txt")).toBeChecked();
  });

  test("no control lies above the last row of the list", async ({ shell }) => {
    const files = await manageFilesOf(shell, "app");
    await everyControlLiesUnderTheList(files);
    await mark(files, "notes.txt");
    await everyControlLiesUnderTheList(files);
    await tap(action(files, "Move"));
    await everyControlLiesUnderTheList(files);
  });
});

test.describe("on a tablet", () => {
  test.skip(({ isMobile }) => !isMobile, "the touch screen is the phone project's");
  test.use({ viewport: { width: 820, height: 1180 } });

  test("the bar lies under the list, each button 44 pixels high or more", async ({ shell }) => {
    const files = await manageFilesOf(shell, "app");
    await mark(files, "notes.txt");
    await screenshot(shell, "manage-tablet");
    await everyControlLiesUnderTheList(files);
    for (const button of await files.getByRole("toolbar").getByRole("button").all())
      expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  });
});

async function everyControlLiesUnderTheList(files: Locator): Promise<void> {
  const { bottom } = await edgesOf(rows(files).last());
  const list = files.getByRole("list", { name: "Entries" });
  const inTheList = await list.getByRole("button").or(list.getByRole("checkbox")).all();
  const controls = await files.getByRole("button").or(files.getByRole("checkbox")).all();
  const others = controls.length - inTheList.length;
  expect(others).toBeGreaterThan(0);
  for (const control of controls.slice(-others))
    expect((await edgesOf(control)).top).toBeGreaterThanOrEqual(bottom);
}

function write(name: string): void {
  writeFileSync(join(folder, name), `${name}\n`);
}

function namesIn(name: string): string[] {
  return readdirSync(join(folder, name)).sort();
}

async function goTo(page: Page, name: string, first = "true"): Promise<void> {
  const ran = await runLine(page, `cd ${folder}/${name}; ${first}`);
  await expect(status(ran).getByLabel("exit 0")).toBeVisible();
  await expect(
    page.getByRole("banner").getByLabel(`Directory ${folder}/${name}`, { exact: true }),
  ).toBeVisible();
}

async function manageFilesOf(page: Page, name: string, first?: string): Promise<Locator> {
  await goTo(page, name, first);
  const sheet = await openTheSheet(page);
  await tap(sheet.getByRole("button", { name: "Manage files" }));
  await expect(sheet).toBeHidden();
  const files = buffer(page);
  await expect(files.getByRole("list", { name: "Entries" })).toBeFocused();
  await expect(files.locator("[aria-current=true]")).toHaveText(name.split("/").at(-1)!);
  await expect(rows(files).first()).toBeVisible();
  return files;
}

async function openTheSheet(page: Page): Promise<Locator> {
  await tap(page.getByRole("banner").getByRole("button", { name: "Files", exact: true }));
  const sheet = page.getByRole("dialog", { name: "Files" });
  await expect(rows(sheet).first()).toBeVisible();
  return sheet;
}

async function walkToDocs(files: Locator): Promise<void> {
  await tap(files.getByRole("button", { name: "Up one folder" }));
  await tap(row(files, "docs, folder"));
  await expect(files.locator("[aria-current=true]")).toHaveText("docs");
}

async function mark(files: Locator, ...names: string[]): Promise<void> {
  for (const name of names) {
    await tap(check(files, name));
    await expect(check(files, name)).toBeChecked();
  }
}

function buffer(page: Page): Locator {
  return page.getByRole("region", { name: "Files", exact: true });
}

function rows(files: Locator): Locator {
  return files
    .getByRole("list", { name: "Entries" })
    .getByRole("button", { name: /, (folder|file)$/ });
}

function row(files: Locator, name: string): Locator {
  return rows(files).and(files.getByRole("button", { name, exact: true }));
}

function check(files: Locator, name: string): Locator {
  return files.getByRole("checkbox", { name: `Mark ${name}`, exact: true });
}

function action(files: Locator, name: string): Locator {
  return files.getByRole("toolbar").getByRole("button", { name, exact: true });
}

function textOf(page: Page): Locator {
  return page.getByTestId("text-view").locator(".cm-content");
}

interface Spot {
  x: number;
  y: number;
}

async function middleOf(shown: Locator): Promise<Spot> {
  const { x, y, width, height } = (await shown.boundingBox())!;
  return { x: x + width / 2, y: y + height / 2 };
}

async function liesUnder(shown: Locator, { x, y }: Spot): Promise<boolean> {
  const box = (await shown.boundingBox())!;
  return x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;
}

async function tapTheMiddleOf(shown: Locator, times: number): Promise<void> {
  const { x, y } = await middleOf(shown);
  const page = shown.page();
  for (let taps = 0; taps < times; taps++) {
    if (test.info().project.use.hasTouch) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
    await page.waitForTimeout(taps % 2 === 0 ? 50 : 200);
  }
}
