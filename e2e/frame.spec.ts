import type { Locator, Page } from "@playwright/test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  bar,
  block,
  chooseFromTheMenu,
  closeEverySession,
  closeSettings,
  commandRow,
  composer,
  edgesOf,
  expect,
  openMenu,
  openSettings,
  output,
  runLine,
  screenshot,
  settings,
  startFreshSession,
  startScreen,
  startShellFromTheStartScreen,
  status,
  tap,
  test,
} from "./support";

test("C-x b lists the open sessions, and a tap on one shows its blocks", async ({ shell }) => {
  await startFreshSession(shell);
  await runLine(shell, "cd /usr");
  await expect(shell.getByRole("banner").getByLabel("Directory /usr")).toBeVisible();
  await startFreshSession(shell);
  await runLine(shell, "echo second");
  await screenshot(shell, "frame-session");

  await shell.keyboard.press("Control+x");
  await expect(prefixSheet(shell).getByRole("heading", { name: "C-x" })).toBeVisible();
  await screenshot(shell, "frame-prefix-sheet");
  await shell.keyboard.press("b");
  const inUsr = candidates(shell).filter({ hasText: /^\*shell\* .+ \/usr/ });
  await expect(candidates(shell).filter({ hasText: "*shell*" }).nth(1)).toBeVisible();
  await expect(inUsr).toHaveCount(1);
  await screenshot(shell, "frame-switch-buffer");
  await inUsr.click();

  await expect(shell.getByRole("banner").getByLabel("Directory /usr")).toBeVisible();
  await expect(block(shell, "cd /usr")).toBeVisible();
  await expect(shell.getByRole("article", { name: "echo second" })).toHaveCount(0);
});

test("Words typed into Run command find the commands that start with them", async ({ shell }) => {
  await chooseFromTheMenu(shell, "Run command");
  await expect(minibuffer(shell)).toBeFocused();
  await shell.keyboard.type("open f");
  await expect(candidates(shell).locator(".value")).toHaveText(["Open file", "Open folder"]);
  await screenshot(shell, "frame-open-f");
  await candidates(shell).filter({ hasText: "Open file" }).click();
  await expect(minibufferSheet(shell)).toContainText("Open file:");
  await shell.keyboard.press("Control+g");
  await expect(minibufferSheet(shell)).toBeHidden();
});

test("M-x, then start shell, opens a new session on the machine picked", async ({ shell }) => {
  const machine = await machineInHeader(shell).innerText();
  await runLine(shell, "echo before");
  await commandRow(shell).getByRole("button", { name: "Command" }).click();
  await expect(minibuffer(shell)).toBeFocused();
  await shell.keyboard.type("start shell");
  await screenshot(shell, "frame-run-a-command");
  await shell.keyboard.press("Enter");

  await expect(minibufferSheet(shell)).toContainText("Start shell on:");
  await screenshot(shell, "frame-pick-a-machine");
  await candidates(shell).filter({ hasText: machine }).first().click();
  await expect(shell.getByRole("article")).toHaveCount(0);
  await expect(machineInHeader(shell)).toHaveText(machine);
  await expect(output(await runLine(shell, "echo after"))).toHaveText("after");
});

test("The frame's key row hides while a running block has the keys", async ({ shell }) => {
  await expect(commandRow(shell)).toBeVisible();
  const cat = await runLine(shell, "cat");
  await output(cat).click();
  const keyBar = shell.getByRole("toolbar", { name: "Keys" });
  await expect(keyBar).toBeVisible();
  await expect(commandRow(shell)).toBeHidden();
  await screenshot(shell, "frame-running-program");

  await shell.keyboard.press("Control+x");
  await expect(output(cat)).toContainText("^X");
  await expect(prefixSheet(shell)).toHaveCount(0);

  await keyBar.getByRole("button", { name: "Back to the command line" }).click();
  await expect(commandRow(shell)).toBeVisible();
});

test("Close in Machines and settings asks by touch before it ends a program", async ({ shell }) => {
  await closeEverySession(shell);
  await startShellFromTheStartScreen(shell);
  const program = await runLine(shell, "sleep 300");
  const machine = await machineInHeader(shell).innerText();
  await pressClose(shell);
  await expect(settings(shell)).toBeHidden();
  await expect(minibufferSheet(shell)).toContainText(
    `A program is running in *shell* ${machine}; close it anyway? `,
  );
  await expect(minibuffer(shell)).toBeFocused();
  await screenshot(shell, "frame-close-asks");
  await candidates(shell).filter({ hasText: "No" }).click();
  await expect(minibufferSheet(shell)).toBeHidden();
  await expect(settings(shell)).toBeHidden();
  await expect(status(program)).toContainText("Running");

  await pressClose(shell);
  await candidates(shell).filter({ hasText: "Yes" }).click();
  await expect(startScreen(shell)).toBeVisible();
});

test("Close in Machines and settings asks for a program of a session not on screen", async ({
  shell,
}) => {
  await closeEverySession(shell);
  await startShellFromTheStartScreen(shell);
  await runLine(shell, "sleep 300");
  const machine = await machineInHeader(shell).innerText();
  await startFreshSession(shell);
  await openSettings(shell);
  const others = settings(shell)
    .getByRole("listitem")
    .filter({ hasNot: shell.locator("[aria-current=true]") });
  await others.getByRole("button", { name: /^Close session on / }).click();
  await expect(minibufferSheet(shell)).toContainText(
    `A program is running in *shell* ${machine}; close it anyway? `,
  );
  await candidates(shell).filter({ hasText: "Yes" }).click();
  await openSettings(shell);
  await expect(settings(shell).getByRole("button", { name: /^Close session on / })).toHaveCount(1);
  await closeSettings(shell);
});

test("Close buffer of the menu asks before it ends a program", async ({ shell }) => {
  const program = await runLine(shell, "sleep 60");
  await chooseFromTheMenu(shell, "Close buffer");
  await expect(minibufferSheet(shell)).toContainText("A program is running in *shell* ");
  await candidates(shell).filter({ hasText: "No" }).click();
  await expect(minibufferSheet(shell)).toBeHidden();
  await expect(status(program)).toContainText("Running");
});

test("A tap on the machine's name in the header lists the buffers", async ({ shell }) => {
  const machine = await machineInHeader(shell).innerText();
  await machineInHeader(shell).getByRole("button").click();
  await expect(
    candidates(shell)
      .filter({ hasText: `*shell* ${machine}` })
      .first(),
  ).toBeVisible();
});

test("a tap in the header lets go of a C-x that waits for its key", async ({ shell }) => {
  await shell.keyboard.press("Control+x");
  await expect(prefixSheet(shell)).toBeVisible();
  await machineInHeader(shell).getByRole("button").click();
  await expect(candidates(shell).first()).toBeVisible();
  await expect(prefixSheet(shell)).toHaveCount(0);
});

test("A line left half written in one session is there again after a visit to another buffer", async ({
  shell,
}) => {
  await runLine(shell, "echo kept");
  await commandLine(shell).fill("git commit -m 'half");
  await chooseFromTheMenu(shell, "Show buffers");
  await expect(machineInHeader(shell)).toHaveText("*Buffers*");
  await expect(composer(shell)).toBeHidden();
  await screenshot(shell, "frame-buffer-list");

  await shell.getByRole("listbox", { name: "Buffers" }).press("q");
  await expect(composer(shell)).toBeVisible();
  await expect(commandLine(shell)).toHaveValue("git commit -m 'half");
  await expect(block(shell, "echo kept")).toBeVisible();
});

test("The swipe keys are as wide and as tall as on main", async ({ shell, isMobile }) => {
  test.skip(!isMobile, "the sizes are the phone's");
  const keyboard = composer(shell).getByRole("button", { name: "Keyboard" });
  if ((await keyboard.getAttribute("aria-pressed")) === "true") await keyboard.click();
  await composer(shell).getByRole("button", { name: "Show the swipe keys" }).click();
  const keys = composer(shell).getByRole("region", { name: "Suggestions" }).locator(".keys");
  await expect(keys).toBeVisible();
  await expect(commandRow(shell)).toBeInViewport({ ratio: 1 });
  expect(await keys.boundingBox()).toMatchObject({ width: 412, height: 184 });
});

test("every plain key goes into the command line, and the menu opens the frame's lists", async ({
  shell,
}) => {
  const ran = await runLine(shell, "echo done");
  await expect(status(ran).getByLabel("exit 0")).toBeVisible();
  await commandLine(shell).click();
  await shell.keyboard.type("xqgb");
  await expect(commandLine(shell)).toHaveValue("xqgb");
  await commandLine(shell).fill("");

  const menu = await openMenu(shell);
  await screenshot(shell, "frame-menu");
  await shell.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  for (const [row, buffer] of [
    ["Show keys", "*Bindings*"],
    ["Show messages", "*Messages*"],
  ] as const) {
    await chooseFromTheMenu(shell, row);
    await expect(machineInHeader(shell)).toHaveText(buffer);
  }
});

test("On a phone the menu opens upward from the bar, its first row the nearest", async ({
  shell,
  isMobile,
}) => {
  test.skip(!isMobile, "a wide screen hangs the menu from the bar");
  const menu = await openMenu(shell);
  const row = (name: string) => menu.getByRole("button", { name, exact: true });
  const sheetEnds = (await edgesOf(menu)).bottom;
  expect(Math.abs(sheetEnds - (await edgesOf(bar(shell))).top)).toBeLessThanOrEqual(2);
  const nearest = await edgesOf(row("Run command"));
  expect(nearest.top).toBeGreaterThanOrEqual((await edgesOf(row("Log out"))).bottom);
  await shell.keyboard.press("Escape");

  await shell.setViewportSize({ width: 412, height: 360 });
  await openMenu(shell);
  await expect(row("Run command")).toBeInViewport({ ratio: 1 });
  await expect(row("Log out")).not.toBeInViewport();
  await row("Log out").scrollIntoViewIfNeeded();
  await expect(row("Log out")).toBeInViewport({ ratio: 1 });

  await shell.setViewportSize({ width: 320, height: 360 });
  await shell.evaluate(() => (document.documentElement.style.fontSize = "200%"));
  const spillsOver = (element: HTMLElement) => element.scrollHeight > element.clientHeight;
  for (const button of await menu.getByRole("button").all()) {
    expect(await button.evaluate(spillsOver)).toBe(false);
  }
  await shell.evaluate(() => (document.documentElement.style.fontSize = ""));
  await shell.keyboard.press("Escape");
});

test("On a phone a short list lies at the bottom of its buffer", async ({ shell, isMobile }) => {
  test.skip(!isMobile, "a wide screen lists from the top");
  await closeEverySession(shell);
  await startShellFromTheStartScreen(shell);
  await openFile(shell, fileWith("todo.txt", "buy milk\n"));
  await chooseFromTheMenu(shell, "Show buffers");
  const buffers = shell.getByRole("listbox", { name: "Buffers" });
  await expect(buffers.getByRole("option")).toHaveCount(3);
  const place = await edgesOf(buffers);
  expect((await edgesOf(buffers.getByRole("option").last())).bottom).toBeCloseTo(place.bottom, 0);
  expect((await edgesOf(buffers.getByRole("option").first())).top).toBeGreaterThan(place.top + 100);
  await screenshot(shell, "frame-short-list");
});

test("Two doubtful buffers marked in Buffers close with one question", async ({
  shell,
  isMobile,
}) => {
  await closeEverySession(shell);
  await startShellFromTheStartScreen(shell);
  const machine = await machineInHeader(shell).innerText();
  await runLine(shell, "cat");
  await openFile(shell, fileWith("todo.txt", "buy milk\n"));
  await textOf(shell).click();
  await shell.keyboard.type("bread ");
  await chooseFromTheMenu(shell, "Show buffers");
  const buffers = shell.getByRole("listbox", { name: "Buffers" });
  const titles = buffers.locator(".row-title");
  await expect(buffers.getByRole("option").filter({ hasText: "todo.txt" })).toContainText(
    "not saved",
  );
  await expect(buffers.getByRole("option").filter({ hasText: "*shell*" })).toContainText("running");
  await screenshot(shell, "frame-buffers");

  if (isMobile) {
    await tap(commandRow(shell).getByRole("button", { name: "Sort" }));
    await expect(minibufferSheet(shell)).toContainText("Sort by: ");
    await screenshot(shell, "frame-buffers-sort");
    await tap(candidates(shell).filter({ hasText: "Name" }));
  } else {
    await shell
      .getByRole("group", { name: "Columns" })
      .getByRole("button", { name: "Name" })
      .click();
  }
  await expect(titles).toHaveText(["*Buffers*", `*shell* ${machine}`, "todo.txt"]);

  await tap(buffers.getByRole("checkbox", { name: `Mark *shell* ${machine}` }));
  await tap(buffers.getByRole("checkbox", { name: "Mark todo.txt" }));
  const marked = shell.getByRole("toolbar", { name: "The marked rows" });
  await expect(marked).toContainText("2 marked");
  await screenshot(shell, "frame-buffers-marked");

  await tap(marked.getByRole("button", { name: "Close" }));
  await expect(minibufferSheet(shell)).toContainText(
    "Close 2 buffers? 2 lose changes or end a program. ",
  );
  await screenshot(shell, "frame-buffers-close-asks");
  await tap(candidates(shell).filter({ hasText: "Yes" }));
  await expect(titles).toHaveText(["*Buffers*"]);
  await expect(marked).toBeHidden();
});

test("Describe function opens a card, and its Run runs the command", async ({ shell }) => {
  await chooseFromTheMenu(shell, "Run command");
  for (const answer of ["describe-function", "show-buffers"]) {
    await minibuffer(shell).fill(answer);
    await shell.keyboard.press("Enter");
  }
  const card = shell.getByRole("region", { name: "Show buffers" });
  await expect(card.getByRole("heading")).toHaveText("Show buffers");
  await expect(card.locator("dt")).toHaveText(["Does", "Asks", "Keys", "Defined"]);
  await expect(card.locator("dd")).toHaveText([
    "List the open buffers; a tap shows one.",
    "Nothing",
    "C-x C-b",
    "Built in",
  ]);
  await screenshot(shell, "frame-card-of-a-function");
  await tap(card.getByRole("button", { name: "Run" }));
  await expect(machineInHeader(shell)).toHaveText("*Buffers*");
  await expect(shell.getByRole("listbox", { name: "Buffers" })).toBeVisible();
});

test("About shows the one buffer marked in Buffers, and its Close closes it", async ({ shell }) => {
  const file = fileWith("todo.txt", "buy milk\n");
  await openFile(shell, file);
  await chooseFromTheMenu(shell, "Show buffers");
  const buffers = shell.getByRole("listbox", { name: "Buffers" });
  const marked = shell.getByRole("toolbar", { name: "The marked rows" });
  await tap(buffers.getByRole("checkbox", { name: "Mark *Buffers*" }));
  await tap(buffers.getByRole("checkbox", { name: "Mark todo.txt" }));
  await expect(marked.getByRole("button", { name: "About" })).toBeDisabled();
  await tap(buffers.getByRole("checkbox", { name: "Mark *Buffers*" }));
  await screenshot(shell, "frame-buffers-one-marked");
  await tap(marked.getByRole("button", { name: "About" }));

  const card = shell.getByRole("region", { name: "todo.txt" });
  await expect(machineInHeader(shell)).toHaveText("*About*");
  await expect(card.locator("dt")).toHaveText(["File", "State", "Mode"]);
  await expect(card.locator("dd")).toHaveText([file, "no changes", /^Text/]);
  await tap(card.getByRole("button", { name: "Text" }));
  await expect(shell.getByRole("listbox", { name: "Mode of todo.txt" })).toBeVisible();
  await shell.keyboard.press("q");

  await tap(card.getByRole("button", { name: "Show" }));
  await textOf(shell).click();
  await shell.keyboard.type("bread ");
  await machineInHeader(shell).getByRole("button").click();
  await tap(candidates(shell).filter({ hasText: "*About*" }));
  await expect(card.locator("dd").nth(1)).toHaveText("not saved");
  await screenshot(shell, "frame-card-of-a-buffer");
  await tap(card.getByRole("button", { name: "Save" }));
  await expect(card.locator("dd").nth(1)).toHaveText("no changes");

  await tap(card.getByRole("button", { name: "Close" }));
  await expect(machineInHeader(shell)).toHaveText("*Buffers*");
  await expect(buffers.getByRole("option").filter({ hasText: "todo.txt" })).toHaveCount(0);
});

test("The Filter key of a list narrows it to the rows with the words typed", async ({ shell }) => {
  await openFile(shell, fileWith("todo.txt", "buy milk\n"));
  await chooseFromTheMenu(shell, "Show buffers");
  await tap(commandRow(shell).getByRole("button", { name: "Filter" }));
  await expect(shell.getByTestId("list-filter")).toBeFocused();
  await shell.keyboard.type("todo");
  const rows = shell.getByRole("listbox", { name: "Buffers" }).getByRole("option");
  await expect(rows).toHaveCount(1);
  await screenshot(shell, "frame-buffers-filter");
  await tap(commandRow(shell).getByRole("button", { name: "Sort" }));
  await expect(minibuffer(shell)).toBeFocused();
  await tap(candidates(shell).filter({ hasText: "Name" }));
  await expect(minibufferSheet(shell)).toBeHidden();
  await expect(shell.getByTestId("list-filter")).toHaveValue("todo");
  await tap(rows);
  await expect(textOf(shell)).toContainText("buy milk");
});

test("On a phone Machines and settings lies whole at the bottom of its drawer", async ({
  shell,
  isMobile,
}) => {
  test.skip(!isMobile, "a wide screen starts at the top");
  await shell.setViewportSize({ width: 412, height: 1400 });
  const drawer = await openSettings(shell);
  const paddingAndGap = 12 + 8;
  const parts = await drawer.locator(".panel > *, .touch-only > *").evaluateAll((elements) =>
    elements
      .map((element) => element.getBoundingClientRect())
      .filter(({ height }) => height > 0)
      .map(({ top, bottom }) => ({ top, bottom })),
  );
  expect(parts[0]!.top).toBeGreaterThan(paddingAndGap);
  expect(Math.abs(1400 - parts.at(-1)!.bottom)).toBeLessThanOrEqual(paddingAndGap);
  for (const [index, part] of parts.slice(1).entries()) {
    expect(part.top - parts[index]!.bottom).toBeLessThanOrEqual(paddingAndGap);
  }
  await closeSettings(shell);
});

test("Ctrl of the key row, then r, finds a line of the history", async ({ shell }) => {
  await runLine(shell, "echo found");
  await commandLine(shell).click();
  await commandRow(shell).getByRole("button", { name: "Ctrl" }).click();
  await expect(commandLine(shell)).toBeFocused();
  await shell.keyboard.insertText("r");
  const history = shell.getByRole("dialog", { name: "History" });
  await expect(history).toBeVisible();
  const search = await edgesOf(history.getByRole("searchbox", { name: "Search history" }));
  expect(await edgesOf(history.getByRole("button", { name: "Close history" }))).toEqual(search);
  await screenshot(shell, "frame-history");
  await expect(commandLine(shell)).toHaveValue("");
  await shell.keyboard.press("Control+x");
  await expect(prefixSheet(shell)).toHaveCount(0);
  await shell.getByRole("button", { name: "Close history" }).click();
});

test("a character typed into a program is the program's, with Ctrl of the row still on", async ({
  shell,
}) => {
  const cat = await runLine(shell, "cat");
  await commandRow(shell).getByRole("button", { name: "Ctrl" }).click();
  await output(cat).click();
  await expect(shell.getByRole("toolbar", { name: "Keys" })).toBeVisible();
  await shell.keyboard.insertText("x");
  await expect(output(cat)).toContainText("x");
  await expect(prefixSheet(shell)).toHaveCount(0);
});

test("a long buffer name ends in an ellipsis, and the row hides on a low screen", async ({
  shell,
}) => {
  await shell.setViewportSize({ width: 360, height: 640 });
  await expect(commandRow(shell)).toBeVisible();
  const name = machineInHeader(shell).getByRole("button");
  expect(await name.evaluate((button) => getComputedStyle(button).textOverflow)).toBe("ellipsis");
  await shell.setViewportSize({ width: 800, height: 360 });
  await expect(commandRow(shell)).toBeHidden();
});

test("With the keyboard up a file keeps its key row, and a shell hides it", async ({ shell }) => {
  const full = shell.viewportSize()!;
  const keyboardUp = { width: full.width, height: 420 };
  await expect(commandRow(shell)).toBeVisible();
  await shell.setViewportSize(keyboardUp);
  await expect(commandRow(shell)).toBeHidden();
  await shell.setViewportSize(full);

  await openFile(shell, fileWith("kept.txt", "buy milk\n"));
  await expect(commandRow(shell)).toBeVisible();
  await shell.setViewportSize(keyboardUp);
  await expect(commandRow(shell)).toBeInViewport({ ratio: 1 });
  await expect(textOf(shell)).toBeInViewport();
  await commandRow(shell).getByRole("button", { name: "Quit" }).scrollIntoViewIfNeeded();
  await screenshot(shell, "frame-file-with-the-keyboard-up");
  await commandRow(shell).getByRole("button", { name: "Save" }).click();
  await expect(shell.getByTestId("echo-area")).toContainText("No changes need to be saved");

  await shell.setViewportSize({ width: 800, height: 150 });
  await expect(commandRow(shell)).toBeHidden();
  await expect(textOf(shell).locator(".cm-line").first()).toBeInViewport({ ratio: 1 });
});

test("Quit of the row lets go of the mark in a file", async ({ shell }) => {
  await openFile(shell, fileWith("marked.txt", "buy milk\n"));
  await textOf(shell).click();
  await shell.keyboard.press("Alt+Shift+<");
  await commandRow(shell).getByRole("button", { name: "Mark" }).click();
  await shell.keyboard.press("Control+f");
  await expect.poll(() => selectedText(shell)).toBe("b");
  await commandRow(shell).getByRole("button", { name: "Quit" }).click();
  await expect.poll(() => selectedText(shell)).toBe("");
});

test("The menu shows a key bound since it was last open", async ({ shell }) => {
  await chooseFromTheMenu(shell, "Show buffers");
  await shell.keyboard.press("Alt+Shift+:");
  await expect(minibuffer(shell)).toBeFocused();
  await minibuffer(shell).fill('(global-set-key "<f9>" \'log-out)');
  await shell.keyboard.press("Enter");
  await expect(minibufferSheet(shell)).toBeHidden();
  const menu = await openMenu(shell);
  await expect(menu.getByRole("button", { name: "Log out" })).toHaveText(/<f9>$/);
  await shell.keyboard.press("Escape");
});

test("The menu takes the place of a question left open", async ({ shell }) => {
  await chooseFromTheMenu(shell, "Open file");
  await expect(minibufferSheet(shell)).toContainText("Open file:");
  await expect(busyRing(shell)).toHaveCount(0);

  const menu = await openMenu(shell);
  await expect(minibufferSheet(shell)).toBeHidden();
  await expect(menu.getByRole("button", { name: "Open file" })).toHaveAccessibleDescription(
    "C-x C-f",
  );
  await menu.getByRole("button", { name: "Run command" }).click();
  await expect(minibufferSheet(shell)).toContainText("Run command:");
  await expect(minibuffer(shell)).toBeFocused();

  await machineInHeader(shell).getByRole("button").click();
  await expect(minibufferSheet(shell)).toContainText("Switch to buffer:");
  await expect(minibuffer(shell)).toBeFocused();
});

test("The menu takes the place of a command that waits for a key", async ({ shell }) => {
  await chooseFromTheMenu(shell, "Show buffers");
  await shell.keyboard.press("Control+h");
  await shell.keyboard.press("k");
  await chooseFromTheMenu(shell, "Run command");
  await expect(minibuffer(shell)).toBeFocused();
  await shell.keyboard.type("start shell");
  await expect(minibuffer(shell)).toHaveValue("start shell");
});

test("A low start screen scrolls to its first row", async ({ shell }) => {
  await closeEverySession(shell);
  await shell.setViewportSize({ width: 800, height: 320 });
  const first = shell.getByRole("main").getByRole("button", { name: "Open file" });
  await first.scrollIntoViewIfNeeded();
  await expect(first).toBeInViewport({ ratio: 1 });
});

test("A changed file wears the dot until it is saved", async ({ shell }) => {
  const dot = shell.getByRole("banner").getByRole("img", { name: "modified" });
  await openFile(shell, fileWith("dotted.txt", "buy milk\n"));
  await expect(dot).toHaveCount(0);
  await textOf(shell).click();
  await shell.keyboard.type("bread ");
  await expect(dot).toBeVisible();
  await screenshot(shell, "frame-changed-file");
  await commandRow(shell).getByRole("button", { name: "Save" }).click();
  await expect(shell.getByTestId("echo-area")).toContainText("Wrote");
  await expect(dot).toHaveCount(0);
});

test("Each row of the menu shows its key and runs its command", async ({ shell }) => {
  await chooseFromTheMenu(shell, "Show buffers");
  const menu = await openMenu(shell);
  await expect(menu.getByRole("button")).toHaveText([
    /^Run command\s*M-x$/,
    /^Open file\s*C-x C-f$/,
    /^Open folder\s*C-x d$/,
    /^Manage files\s*C-x C-j$/,
    /^Start shell\s*C-x t$/,
    /^Show buffers\s*C-x C-b$/,
    /^Close buffer\s*C-x k$/,
    /^Show keys\s*C-h b$/,
    /^Show messages\s*C-h e$/,
    /^Open init file\s*$/,
    /^Show machines and settings\s*$/,
    /^Log out\s*$/,
  ]);
  await shell.keyboard.press("Escape");
  await expect(menu).toBeHidden();

  for (const [row, asks] of [
    ["Run command", "Run command:"],
    ["Open file", "Open file:"],
  ] as const) {
    await chooseFromTheMenu(shell, row);
    await expect(minibufferSheet(shell)).toContainText(asks);
    await shell.keyboard.press("Control+g");
    await expect(minibufferSheet(shell)).toBeHidden();
  }
  for (const [row, buffer] of [
    ["Show keys", "*Bindings*"],
    ["Show messages", "*Messages*"],
    ["Show buffers", "*Buffers*"],
  ] as const) {
    await chooseFromTheMenu(shell, row);
    await expect(machineInHeader(shell)).toHaveText(buffer);
  }
  await chooseFromTheMenu(shell, "Show machines and settings");
  await expect(settings(shell)).toBeVisible();
  await closeSettings(shell);
  await chooseFromTheMenu(shell, "Open folder");
  const files = shell.getByRole("dialog", { name: "Files" });
  await expect(files).toBeVisible();
  await shell.keyboard.press("Escape");
  await expect(files).toBeHidden();
  await chooseFromTheMenu(shell, "Start shell");
  await expect(minibufferSheet(shell)).toContainText("Start shell on:");
  await shell.keyboard.press("Control+g");
  await expect(minibufferSheet(shell)).toBeHidden();
});

test("A letter typed while the menu is open does not reach the command line", async ({ shell }) => {
  await runLine(shell, "echo before");
  await commandLine(shell).fill("echo half");
  const menu = await openMenu(shell);
  await shell.keyboard.type("xqg");
  await expect(menu).toBeVisible();
  await shell.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(commandLine(shell)).toHaveValue("echo half");
});

function fileWith(name: string, contents: string): string {
  const file = join(mkdtempSync(join(tmpdir(), "frame-")), name);
  writeFileSync(file, contents);
  return file;
}

async function openFile(page: Page, file: string): Promise<void> {
  await chooseFromTheMenu(page, "Open file");
  await minibuffer(page).fill(file);
  await page.keyboard.press("Enter");
  await expect(textOf(page)).toBeVisible();
}

async function pressClose(page: Page): Promise<void> {
  const drawer = await openSettings(page);
  await drawer.getByRole("button", { name: /^Close session on / }).click();
}

function busyRing(page: Page): Locator {
  return page.getByRole("banner").getByRole("img", { name: "Busy" });
}

function selectedText(page: Page): Promise<string> {
  return page.evaluate(() => getSelection()!.toString());
}

function textOf(page: Page): Locator {
  return page.getByTestId("text-view").locator(".cm-content");
}

function machineInHeader(page: Page): Locator {
  return page.getByRole("banner").getByRole("heading", { level: 1 });
}

function commandLine(page: Page): Locator {
  return composer(page).getByRole("combobox", { name: "Command line" });
}

function prefixSheet(page: Page): Locator {
  return page.getByRole("region", { name: "C-x" });
}

function minibufferSheet(page: Page): Locator {
  return page.getByTestId("minibuffer");
}

function minibuffer(page: Page): Locator {
  return page.getByTestId("minibuffer-input");
}

function candidates(page: Page): Locator {
  return page.getByRole("listbox", { name: "Candidates" }).getByRole("option");
}
