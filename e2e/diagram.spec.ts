import type { Locator, Page } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import {
  answers,
  echo,
  fileStatus,
  wordsOfTheStatus,
  initFile,
  keyRow,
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
import { chooseFromTheMenu, edgesOf, expect, screenshot, swipe, tap, test } from "./support";

const freeMemory = `(defcommand free-memory ()
  (shell-run "free -h"))

(add-to-list 'touch-row 'free-memory)
`;

const twoCommands = `(defcommand greet ()
  "Say hello."
  :label "Greet"
  (when t
    (message "hello"))
  (shell-run "echo hello"))

(defun twice (number)
  (* 2 number))

(add-to-list 'touch-row 'greet)
`;

const example = readFileSync("src/web/lib/shell/init-example.lisp", "utf8");

const fieldsOfEveryShape = `(defcommand report (folder)
  (shell-run "df -h")
  (setq n 1)
  (when folder
    (message "a folder of the shell" folder)
    (if (file-exists-p "notes") (message "one") (message "two")))
  '("words that are kept"
     "as text"
     "on four"
     "lines")
  (shell-run "a line that leaves no room" folder "for the fields beside it"))
`;

const missingBracket = `(defcommand broken ()
  :label "Broken"
  (shell-run "echo mended")

(defcommand whole ()
  (shell-run "echo whole"))
`;

test.beforeEach(removeTheInitFile);
test.afterEach(removeTheInitFile);

const namesCutShort = (names: Element[]) =>
  names.filter((name) => name.scrollWidth > name.clientWidth).map((name) => name.textContent);

test("A command of your own is made by touch, from no init file to the key row", async ({
  shell,
}) => {
  await openInitFile(shell);
  await expect(shell.getByText("No commands yet. Start with Add.")).toBeVisible();
  await expect(fileStatus(shell)).toHaveText("No init file yet");
  await expectTheRowToStartWith(shell, "Text", "Style", "Undo", "Save");
  await screenshot(shell, "diagram-no-init-file");

  await press(shell, "add");
  await expect(question(shell)).toContainText("Add to the file:");
  await screenshot(shell, "diagram-add-to-the-file");
  await pickRow(shell, "New command");
  await expect(question(shell)).toContainText("Name:");
  await type(shell, "Free memory");
  await expect(heading(shell, "free-memory")).toHaveAttribute("aria-pressed", "true");
  await expect(wordsOfTheStatus(shell)).toHaveText("Not saved · not loaded");
  await screenshot(shell, "diagram-command-selected");

  await press(shell, "toggle-key-row");
  await expect(shell.getByTestId("on-key-row")).toHaveText("On the key row");
  await screenshot(shell, "diagram-on-the-key-row");

  await press(shell, "add");
  await expect(question(shell)).toContainText("Add to Free memory:");
  await expect(answers(shell).first()).toContainText("Shell run");
  expect(await answers(shell).locator(".value").evaluateAll(namesCutShort)).toEqual([]);
  await screenshot(shell, "diagram-add-a-step");
  await pickRow(shell, "Shell run");
  await type(shell, "free -h");
  await expect(selected(shell)).toHaveText(/Shell run/);
  await screenshot(shell, "diagram-step-selected");

  await pressInTheStatusLine(shell, "Save and load");
  await expect(echo(shell)).toHaveText("Init file loaded");
  await expect(question(shell)).toHaveCount(0);
  await expect(fileStatus(shell)).toHaveText("Loaded · runs at every start");
  expect(readFileSync(initFile, "utf8")).toBe(freeMemory);
  await screenshot(shell, "diagram-loaded");

  await keyRow(shell).getByRole("button", { name: "Free memory" }).click();
  await expect(nameInHeader(shell)).toHaveText("*run* free -h");
  await expect(textOf(shell)).toContainText("Mem:");
  await screenshot(shell, "diagram-command-has-run");
  await pressInRow(shell, "close-buffer");
  await expect(nameInHeader(shell)).toHaveText("init.lisp");
});

test("A command is taken off the key row again", async ({ shell }) => {
  writeInitFile(freeMemory);
  await reload(shell);
  const key = keyRow(shell).getByRole("button", { name: "Free memory" });
  await expect(key).toBeVisible();

  await openInitFile(shell);
  await expect(fileStatus(shell)).toHaveText("Loaded · runs at every start");
  await tap(heading(shell, "free-memory"));
  await expect(shell.getByTestId("toggle-key-row")).toHaveText("Take off key row");
  await press(shell, "toggle-key-row");
  await expect(shell.getByTestId("on-key-row")).toHaveCount(0);
  await expect(shell.getByTestId("toggle-key-row")).toHaveText("Put on key row");
  await expect(key).toBeVisible();

  await pressInTheStatusLine(shell, "Save and load");
  await expect(fileStatus(shell)).toHaveText("Loaded · runs at every start");
  await expect(key).toHaveCount(0);
  expect(readFileSync(initFile, "utf8")).not.toContain("add-to-list");
});

test("The example is drawn into an empty file, and Undo takes it back", async ({ shell }) => {
  await openInitFile(shell);
  await tap(shell.getByTestId("start-from-example"));
  await expect(definitions(shell)).toHaveCount(3);
  await expect(wordsOfTheStatus(shell)).toHaveText("Not saved · not loaded");
  await screenshot(shell, "diagram-example");

  await pressInRow(shell, "undo");
  await expect(definitions(shell)).toHaveCount(0);
  await expect(shell.getByTestId("start-from-example")).toBeVisible();
  await expect(fileStatus(shell)).toHaveText("No init file yet");
  expect(existsSync(initFile)).toBe(false);
});

test("The words of a stopped load lead to the step on its line", async ({ shell }) => {
  writeInitFile('(defvar above t)\n\n(define-kye ctl-x-map "j" nil)\n');
  await openInitFile(shell);
  await expect(wordsOfTheStatus(shell)).toHaveText("Saved · not loaded");
  await pressInTheStatusLine(shell, "Load");
  const words = "Stopped at line 3: Symbol's function definition is void: define-kye";
  await expect(wordsOfTheStatus(shell)).toHaveText(words);
  await expect(shell.getByTestId("file-status-button")).toHaveText("Load again");

  await tap(title(shell, "defvar"));
  await expect(selected(shell)).toHaveText(/defvar/);
  await screenshot(shell, "diagram-load-stopped");
  await pressInTheStatusLine(shell, words);
  await expect(selected(shell)).toHaveText(/define-kye/);
  await expect(selected(shell)).toBeInViewport();
  await expect(echo(shell)).toHaveText(
    "init.lisp:3: Symbol's function definition is void: define-kye",
  );
});

test("The text opens at the step that was selected", async ({ shell }) => {
  writeInitFile(twoCommands);
  await openInitFile(shell);
  await tap(title(shell, "shell-run").last());
  await pressInRow(shell, "show-as-text");
  await expectTheRowToStartWith(shell, "Load", "Diagram", "TAB");
  await expect(textOf(shell).locator(".cm-activeLine")).toContainText("echo hello");
  await expect(textOf(shell).locator(".cm-activeLine")).toBeInViewport();
  await screenshot(shell, "diagram-back-in-the-text");
});

test("A missing bracket leaves the rest drawn, and is closed from the bar", async ({ shell }) => {
  writeInitFile(missingBracket);
  await openInitFile(shell);
  await pressInTheStatusLine(shell, "Load");
  await expect(echo(shell)).toContainText("init.lisp:1:");
  await expect(definitions(shell)).toHaveCount(1);
  const broken = shell.getByTestId("unreadable");
  await expect(broken).toContainText("Line 1");
  await expect(broken).toHaveAttribute("aria-pressed", "true");
  await screenshot(shell, "diagram-missing-bracket");

  await press(shell, "close-brackets");
  await expect(definitions(shell)).toHaveCount(2);
  await expect(heading(shell, "broken")).toHaveAttribute("aria-pressed", "true");
  await press(shell, "add");
  await pickStep(shell, "message", "mesage");
  await type(shell, '"done"');
  await tap(heading(shell, "broken"));
  await press(shell, "toggle-key-row");
  await pressInTheStatusLine(shell, "Save and load");
  await expect(echo(shell)).toHaveText("Init file loaded");
  await screenshot(shell, "diagram-bracket-closed");

  await keyRow(shell).getByRole("button", { name: "Broken" }).click();
  await expect(nameInHeader(shell)).toHaveText("*run* echo mended");
  await expect(textOf(shell)).toHaveText("mended");
  await pressInRow(shell, "close-buffer");
  await openInitFile(shell);
  await pressInRow(shell, "show-as-text");
  await expect(textOf(shell)).toContainText('(message "done"))');
});

test("A Load that fails selects the step on the line it names", async ({ shell }) => {
  writeInitFile(`${twoCommands}\n(define-kye ctl-x-map "j" nil)\n`);
  await openInitFile(shell);
  await pressInTheStatusLine(shell, "Load");
  await expect(echo(shell)).toHaveText(
    "init.lisp:13: Symbol's function definition is void: define-kye",
  );
  await expect(selected(shell)).toHaveText(/define-kye/);
  await expect(selected(shell)).toBeInViewport();
});

test("A reload brings the diagram back in the style it had", async ({ shell }) => {
  writeInitFile(twoCommands);
  await openInitFile(shell);
  await tap(heading(shell, "greet"));
  for (const style of ["blocks", "tree"]) {
    await pressInRow(shell, "switch-diagram-style");
    await expect(diagram(shell)).toHaveAttribute("data-style", style);
    await expect(heading(shell, "greet")).toHaveAttribute("aria-pressed", "true");
    await screenshot(shell, `diagram-${style}`);
  }
  await reload(shell);
  await expect(diagram(shell)).toHaveAttribute("data-style", "tree");
  await expect(nameInHeader(shell)).toHaveText("init.lisp");
  await expect(heading(shell, "greet")).toBeVisible();
  await expect(ownButtons(shell).first()).toHaveText(/Text/);
  await pressInRow(shell, "show-as-text");
  await expect(textOf(shell)).toContainText("defcommand greet");
});

test("Every button of the bar lies under the diagram", async ({ shell }) => {
  writeInitFile(`${twoCommands}\n(oops\n`);
  await openInitFile(shell);
  const sizes = [shell.viewportSize()!, { width: 820, height: 1180 }];
  for (const size of sizes) {
    await shell.setViewportSize(size);
    for (const style of ["flow", "blocks", "tree"]) {
      await expect(diagram(shell)).toHaveAttribute("data-style", style);
      await expectTheBarUnderTheDiagram(shell);
      const parts = [
        heading(shell, "greet"),
        heading(shell, "twice"),
        title(shell, "shell-run"),
        shell.getByTestId("unreadable"),
      ];
      for (const part of parts) {
        await tap(part);
        await expect(part).toHaveAttribute("aria-pressed", "true");
        await expectTheBarUnderTheDiagram(shell);
        await expect(part).toBeInViewport();
        await tap(part);
      }
      await screenshot(shell, `diagram-${style}-${size.width}`);
      await pressInRow(shell, "switch-diagram-style");
    }
  }
});

test.describe("on a phone's screen", () => {
  test.use({ viewport: { width: 412, height: 839 } });

  test("the heads of all three commands of the example are in view", async ({ shell }) => {
    writeInitFile(example);
    await openInitFile(shell);
    await expect(diagram(shell)).toHaveAttribute("data-style", "flow");
    await expect(definitions(shell)).toHaveCount(3);
    expect(await diagram(shell).evaluate(({ scrollTop }) => scrollTop)).toBe(0);
    for (const name of ["disk-space", "find-text", "switch-branch"])
      await expect(heading(shell, name)).toBeInViewport({ ratio: 1 });
    await screenshot(shell, "diagram-example-flow");
  });

  test("a field takes a tap above and under its drawn edge", async ({ shell }) => {
    writeInitFile(fieldsOfEveryShape);
    await openInitFile(shell);
    const zones = [
      { style: "flow", height: 44, above: 6 },
      { style: "blocks", height: 36, above: 3 },
    ];
    for (const { style, height, above } of zones) {
      await expect(diagram(shell)).toHaveAttribute("data-style", style);
      const fields = await shell.getByTestId("slot").all();
      expect(fields.length).toBeGreaterThan(5);
      for (const field of fields) await expectTheZone(field, height);
      await expectTheWordsInside(shell.getByTestId("step").filter({ hasText: "on four" }));

      const field = shell.locator('[data-step="shell-run"]').getByTestId("slot").first();
      await tapAbove(field.getByTestId("slot-drawn"), above);
      await expect(question(shell)).toContainText("Run:");
      await expect(shell.getByTestId("minibuffer-input")).toHaveValue("df -h");
      await shell.getByTestId("minibuffer-quit").click();
      await pressInRow(shell, "switch-diagram-style");
    }
  });
});

test.describe("the lists of the app", () => {
  test.skip(({ isMobile }) => !isMobile, "one project opens each of them");

  test("name the diagram, its commands and its keys", async ({ shell }) => {
    writeInitFile(twoCommands);
    await openInitFile(shell);
    await expect(shell.getByRole("banner")).toContainText("Diagram");

    await runCommand(shell, "find-key");
    await type(shell, "show-as-text");
    await expect(echo(shell)).toContainText("C-c C-d");

    await pressInRow(shell, "run-command");
    await shell.getByTestId("minibuffer-input").fill("show-as-text");
    await expect(answers(shell).first()).toContainText("Show as text");
    await expect(answers(shell).first()).toContainText("q");
    await shell.getByTestId("minibuffer-quit").click();

    const lists: [string, string, string[]][] = [
      ["show-buffers", "init.lisp", ["Diagram", ".config/web-shell"]],
      ["show-keys", "diagram style", ["Switch diagram style", "v"]],
      ["show-commands", "diagram", ["Add to diagram", "Diagram"]],
      ["describe-mode", "diagram style", ["Switch diagram style", "v"]],
    ];
    for (const [command, filter, expected] of lists) {
      await openInitFile(shell);
      await runCommand(shell, command);
      const list = shell.getByTestId("list-view");
      await expect(list).toBeVisible();
      const filterOfALongList = shell.getByTestId("list-filter");
      if (await filterOfALongList.isVisible()) await filterOfALongList.fill(filter);
      for (const words of expected) await expect(list).toContainText(words);
      await screenshot(shell, `diagram-in-${command}`);
    }

    await openInitFile(shell);
    await runCommand(shell, "describe-function");
    await type(shell, "show-as-diagram");
    await expect(shell.getByTestId("card-view")).toContainText("Show as diagram");
    await screenshot(shell, "diagram-in-describe-function");

    await openInitFile(shell);
    await keyRow(shell).getByRole("button", { name: "Ctrl" }).click();
    await shell.keyboard.press("c");
    await expect(shell.getByTestId("prefix-sheet")).toContainText("Show as text");
    await screenshot(shell, "diagram-in-the-prefix-sheet");
  });
});

async function expectTheZone(field: Locator, height: number): Promise<void> {
  await field.scrollIntoViewIfNeeded();
  const zone = (await field.boundingBox())!;
  expect(zone.height).toBeCloseTo(height, 1);
  expect(zone.width).toBeGreaterThanOrEqual(44);
  expect((await field.getByTestId("slot-drawn").boundingBox())!.height).toBeCloseTo(28, 1);
  expect(await field.evaluate(takesTheTapsInItsZone)).toBe(true);
}

async function expectTheWordsInside(step: Locator): Promise<void> {
  const card = await edgesOf(step);
  const words = await edgesOf(step.locator("code"));
  expect(words.bottom - words.top).toBeGreaterThan(44);
  expect(words.top).toBeGreaterThan(card.top + 4);
  expect(words.bottom).toBeLessThan(card.bottom - 4);
}

function takesTheTapsInItsZone(field: Element): boolean {
  const { left, width, top, bottom } = field.getBoundingClientRect();
  return [top + 1, bottom - 1].every((y) =>
    field.contains(document.elementFromPoint(left + width / 2, y)),
  );
}

async function tapAbove(drawn: Locator, distance: number): Promise<void> {
  await drawn.scrollIntoViewIfNeeded();
  const { x, y, width } = (await drawn.boundingBox())!;
  const [across, down] = [x + width / 2, y - distance];
  if (test.info().project.use.hasTouch) await drawn.page().touchscreen.tap(across, down);
  else await drawn.page().mouse.click(across, down);
}

async function expectTheRowToStartWith(page: Page, ...labels: string[]): Promise<void> {
  for (const [index, label] of labels.entries())
    await expect(ownButtons(page).nth(index)).toContainText(label);
}

async function expectTheBarUnderTheDiagram(page: Page): Promise<void> {
  const { bottom } = await edgesOf(diagram(page));
  const buttons = await page.getByTestId("action-bar").getByRole("button").all();
  expect(buttons.length).toBeGreaterThan(0);
  for (const button of buttons) {
    const edges = await edgesOf(button);
    expect(edges.top).toBeGreaterThanOrEqual(bottom);
    expect(edges.bottom).toBeLessThanOrEqual(page.viewportSize()!.height);
  }
}

async function pickRow(page: Page, label: string): Promise<void> {
  await tap(answers(page).filter({ has: page.getByText(label, { exact: true }) }));
}

async function pickStep(page: Page, name: string, letters: string): Promise<void> {
  const board = question(page).locator(".keys");
  if (test.info().project.use.isMobile) await swipe(page, letters, board);
  else await page.getByTestId("minibuffer-input").fill(name);
  await expect(page.getByTestId("minibuffer-input")).toHaveValue(name);
  await page.getByTestId("minibuffer-accept").click();
}

async function type(page: Page, text: string): Promise<void> {
  const input = page.getByTestId("minibuffer-input");
  await expect(input).toHaveValue("");
  await input.fill(text);
  await page.getByTestId("minibuffer-accept").click();
}

async function runCommand(page: Page, name: string): Promise<void> {
  await chooseFromTheMenu(page, "Run command");
  await type(page, name);
}

async function press(page: Page, button: string): Promise<void> {
  await tap(page.getByTestId("action-bar").getByTestId(button));
}

async function pressInRow(page: Page, command: string): Promise<void> {
  await tap(keyRow(page).locator(`[data-command="${command}"]`));
}

function diagram(page: Page): Locator {
  return page.getByTestId("diagram");
}

function definitions(page: Page): Locator {
  return page.getByTestId("definition");
}

function heading(page: Page, name: string): Locator {
  return page.locator(`[data-definition="${name}"]`).getByTestId("definition-heading");
}

function title(page: Page, head: string): Locator {
  return page.locator(`[data-step="${head}"] button[aria-pressed]`);
}

function selected(page: Page): Locator {
  return diagram(page).locator('[aria-pressed="true"]');
}
