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
  question,
  reload,
  removeTheInitFile,
  textOf,
  writeInitFile,
} from "./init-file-steps";
import {
  block,
  chooseFromTheMenu,
  edgesOf,
  expect,
  output,
  screenshot,
  swipe,
  tap,
  test,
} from "./support";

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

const missingBracket = `(defcommand broken ()
  :label "Broken"
  (shell-run "echo mended")

(defcommand whole ()
  (shell-run "echo whole"))
`;

test.beforeEach(removeTheInitFile);
test.afterEach(removeTheInitFile);

test("A command of your own is made by touch, from the example to the key row", async ({
  shell,
}) => {
  await openInitFile(shell);
  await expectTheRowToStartWith(shell, "Load", "Diagram", "TAB");
  await pressInRow(shell, "diagram-show");
  await expect(definitions(shell)).toHaveCount(3);
  await expectTheRowToStartWith(shell, "Load", "Text", "Style", "Undo", "Save");
  await screenshot(shell, "diagram-example");

  await press(shell, "new-command");
  await type(shell, "hello");
  await expect(heading(shell, "hello")).toHaveAttribute("aria-pressed", "true");
  await screenshot(shell, "diagram-command-selected");

  await press(shell, "definition-add-step");
  await pickStep(shell, "shell-run", "shelrun");
  await type(shell, "echo hello from a step");
  await expect(selected(shell)).toHaveText(/shell-run/);
  await screenshot(shell, "diagram-step-selected");

  await tap(selected(shell));
  await press(shell, "add-line");
  await pickStep(shell, "add-to-list", "adtolist");
  await type(shell, "'touch-row");
  await type(shell, "'hello");
  await expect(selected(shell)).toHaveText(/add-to-list/);

  await load(shell);
  await expect(question(shell)).toContainText("Make missing folder");
  await type(shell, "y");
  await expect(echo(shell)).toHaveText("Init file loaded");
  expect(readFileSync(initFile, "utf8")).toContain(
    `(defcommand hello ()
  "Describe what this command does."
  (shell-run "echo hello from a step"))

(add-to-list 'touch-row 'hello)
`,
  );
  await screenshot(shell, "diagram-loaded");

  await keyRow(shell).getByRole("button", { name: "hello" }).click();
  await expect(output(block(shell, "echo hello from a step"))).toHaveText("hello from a step");

  await openInitFile(shell);
  await tap(title(shell, "shell-run").last());
  await pressInRow(shell, "diagram-show-text");
  await expect(textOf(shell).locator(".cm-activeLine")).toContainText("echo hello from a step");
  await expect(textOf(shell).locator(".cm-activeLine")).toBeInViewport();
  await screenshot(shell, "diagram-back-in-the-text");
});

test("A missing bracket leaves the rest drawn, and is closed from the bar", async ({ shell }) => {
  writeInitFile(missingBracket);
  await openInitFile(shell);
  await load(shell);
  await expect(echo(shell)).toContainText("init.lisp:1:");
  await pressInRow(shell, "diagram-show");
  await expect(definitions(shell)).toHaveCount(1);
  const broken = shell.getByTestId("unreadable");
  await expect(broken).toContainText("Line 1");
  await expect(broken).toHaveAttribute("aria-pressed", "true");
  await screenshot(shell, "diagram-missing-bracket");

  await press(shell, "close-brackets");
  await expect(definitions(shell)).toHaveCount(2);
  await expect(heading(shell, "broken")).toHaveAttribute("aria-pressed", "true");
  await press(shell, "definition-add-step");
  await pickStep(shell, "message", "mesage");
  await type(shell, '"done"');
  await tap(selected(shell));
  await press(shell, "add-line");
  await pickStep(shell, "add-to-list", "adtolist");
  await type(shell, "'touch-row");
  await type(shell, "'broken");
  await load(shell);
  await expect(echo(shell)).toHaveText("Init file loaded");
  await screenshot(shell, "diagram-bracket-closed");

  await keyRow(shell).getByRole("button", { name: "Broken" }).click();
  await expect(output(block(shell, "echo mended"))).toHaveText("mended");
  await openInitFile(shell);
  await pressInRow(shell, "diagram-show-text");
  await expect(textOf(shell)).toContainText('(message "done"))');
});

test("A Load that fails selects the step on the line it names", async ({ shell }) => {
  writeInitFile(`${twoCommands}\n(define-kye ctl-x-map "j" nil)\n`);
  await openInitFile(shell);
  await pressInRow(shell, "diagram-show");
  await load(shell);
  await expect(echo(shell)).toHaveText(
    "init.lisp:13: Symbol's function definition is void: define-kye",
  );
  await expect(selected(shell)).toHaveText(/define-kye/);
  await expect(selected(shell)).toBeInViewport();
});

test("A reload brings the diagram back in the style it had", async ({ shell }) => {
  writeInitFile(twoCommands);
  await openInitFile(shell);
  await pressInRow(shell, "diagram-show");
  for (const style of ["blocks", "tree"]) {
    await pressInRow(shell, "diagram-cycle-style");
    await expect(diagram(shell)).toHaveAttribute("data-style", style);
    await expect(heading(shell, "greet")).toHaveAttribute("aria-pressed", "true");
    await screenshot(shell, `diagram-${style}`);
  }
  await reload(shell);
  await expect(diagram(shell)).toHaveAttribute("data-style", "tree");
  await expect(nameInHeader(shell)).toHaveText("init.lisp");
  await expect(heading(shell, "greet")).toBeVisible();
  await expect(ownButtons(shell).first()).toHaveText(/Load/);
  await pressInRow(shell, "diagram-show-text");
  await expect(textOf(shell)).toContainText("defcommand greet");
});

test("Every button of the bar lies under the diagram", async ({ shell }) => {
  writeInitFile(`${twoCommands}\n(oops\n`);
  await openInitFile(shell);
  await pressInRow(shell, "diagram-show");
  await tap(heading(shell, "greet"));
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
      await pressInRow(shell, "diagram-cycle-style");
    }
  }
});

test.describe("the lists of the app", () => {
  test.skip(({ isMobile }) => !isMobile, "one project opens each of them");

  test("name the diagram, its commands and its keys", async ({ shell }) => {
    writeInitFile(twoCommands);
    await openInitFile(shell);
    await pressInRow(shell, "diagram-show");
    await expect(shell.getByRole("banner")).toContainText("Diagram");

    await runCommand(shell, "where-is");
    await type(shell, "diagram-show-text");
    await expect(echo(shell)).toContainText("C-c C-d");

    await pressInRow(shell, "execute-extended-command");
    await shell.getByTestId("minibuffer-input").fill("diagram-show-text");
    await expect(answers(shell).first()).toContainText("Text");
    await expect(answers(shell).first()).toContainText("q");
    await shell.getByTestId("minibuffer-quit").click();

    const lists: [string, string, string[]][] = [
      ["list-buffers", "init.lisp", ["Diagram", ".config/web-shell/init.lisp"]],
      ["describe-bindings", "Style", ["Style", "v"]],
      ["list-commands", "diagram-", ["diagram-new-command", "Diagram"]],
      ["describe-mode", "Style", ["Style", "v"]],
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
    await type(shell, "diagram-show");
    await expect(shell.getByTestId("list-view")).toContainText("diagram-show");
    await screenshot(shell, "diagram-in-describe-function");

    await openInitFile(shell);
    await keyRow(shell).getByRole("button", { name: "Ctrl" }).click();
    await shell.keyboard.press("c");
    await expect(shell.getByTestId("prefix-sheet")).toContainText("Text");
    await screenshot(shell, "diagram-in-the-prefix-sheet");
  });
});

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
  await chooseFromTheMenu(page, "Run a command");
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
