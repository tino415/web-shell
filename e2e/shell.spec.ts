import type { Locator, Page } from "@playwright/test";
import {
  bar,
  block,
  closeCurrentSession,
  closeSettings,
  composer,
  connectionStatus,
  edgesOf,
  expect,
  openSettings,
  output,
  phoneKeyboardOn,
  runLine,
  screenshot,
  settings,
  startFreshSession,
  status,
  test,
} from "./support";

test("echo hello shows its block, its output and exit 0", async ({ shell }) => {
  const hello = await runLine(shell, "echo hello");
  await expect(output(hello)).toHaveText("hello");
  await expect(status(hello).getByLabel("exit 0")).toBeVisible();
  await expect(hello.getByText("echo hello")).toBeVisible();
});

test("a failing command shows its exit code", async ({ shell }) => {
  const failing = await runLine(shell, "sh -c 'exit 3'");
  await expect(status(failing).getByLabel("exit 3")).toHaveText("3");
});

test("cd moves the session and the header and page title follow", async ({ shell }) => {
  const cd = await runLine(shell, "cd /tmp");
  await expect(status(cd).getByLabel("exit 0")).toBeVisible();
  await expect(shell.getByRole("banner").getByLabel("Directory /tmp")).toBeVisible();
  await expect(shell).toHaveTitle("/tmp · web-shell");
  const pwd = await runLine(shell, "pwd");
  await expect(output(pwd)).toHaveText("/tmp");
  await expect(pwd.getByText("/tmp", { exact: true }).first()).toBeVisible();
});

test("a running command can be interrupted", async ({ shell }) => {
  const sleeping = await runLine(shell, "sleep 100");
  await expect(status(sleeping)).toContainText("Running");
  await sleeping.getByRole("button", { name: "Interrupt" }).click();
  await expect(status(sleeping)).toContainText(/SIGINT|130/);
});

test("the key bar types into a running program", async ({ shell }) => {
  const reading = await runLine(shell, "read x; echo got $x");
  await output(reading).click();
  const keys = shell.getByRole("toolbar", { name: "Keys" });
  await expect(keys).toBeVisible();
  await expect(shell.getByRole("region", { name: "Command composer" })).toBeHidden();
  await shell.keyboard.type("abc");
  await keys.getByRole("button", { name: "Enter" }).click();
  await expect(output(reading)).toContainText("got abc");
  await expect(status(reading).getByLabel("exit 0")).toBeVisible();
  await expect(keys).toBeHidden();
  await expect(shell.getByRole("region", { name: "Command composer" })).toBeVisible();
});

test("Ctrl of the key bar reaches the letters a phone keyboard still composes", async ({
  shell,
}) => {
  const program = await runLine(shell, "stty raw -echo; echo ready; cat -v");
  await expect(output(program)).toContainText("ready");
  await output(program).click();
  const ctrl = shell.getByRole("toolbar", { name: "Keys" }).getByRole("button", {
    name: "Ctrl",
    exact: true,
  });
  const keyboard = await phoneKeyboardOn(shell);
  await keyboard.compose("a");
  await keyboard.compose("b");
  await ctrl.click();
  await keyboard.compose("x");
  await expect(ctrl).toHaveAttribute("aria-pressed", "false");
  await ctrl.click();
  await keyboard.compose("f");
  await keyboard.compose("q");
  await keyboard.finishWord();
  await expect(output(program)).toContainText("ab^X^Fq");
});

test("Ctrl of the key bar leaves a word alone that the phone keyboard held before", async ({
  shell,
}) => {
  const program = await runLine(shell, "stty raw -echo; echo ready; cat -v");
  await expect(output(program)).toContainText("ready");
  await output(program).click();
  const keyboard = await phoneKeyboardOn(shell);
  await keyboard.compose("c");
  await keyboard.compose("d");
  await shell
    .getByRole("toolbar", { name: "Keys" })
    .getByRole("button", { name: "Ctrl", exact: true })
    .click();
  await keyboard.finishWord();
  await expect(output(program)).toContainText("cd");
  await keyboard.compose("x");
  await expect(output(program)).toContainText("cd^X");
});

test("Ctrl of the key bar waits for the letter while the terminal reports its focus", async ({
  shell,
}) => {
  const asksForFocus = "stty raw -echo; printf 'ready\\033[?1004h'; cat -v";
  const program = await runLine(shell, asksForFocus);
  await expect(output(program)).toContainText("ready");
  await output(program).click();
  const typing = output(program).getByRole("textbox");
  await expect(typing).toBeFocused();
  await typing.blur();
  await shell
    .getByRole("toolbar", { name: "Keys" })
    .getByRole("button", { name: "Ctrl", exact: true })
    .click();
  await output(program).click();
  await shell.keyboard.insertText("x");
  await expect(output(program)).toContainText("^[[I^X");
});

test("the key bar gives the composer back while the block keeps running", async ({ shell }) => {
  const cat = await runLine(shell, "cat");
  await output(cat).click();
  const keys = shell.getByRole("toolbar", { name: "Keys" });
  await keys.getByRole("button", { name: "Back to the command line" }).click();
  await expect(keys).toBeHidden();
  await expect(status(cat)).toContainText("Running");
  await output(cat).click();
  await keys.getByRole("button", { name: "Ctrl-D" }).click();
  await expect(status(cat).getByLabel("exit 0")).toBeVisible();
});

test("another session gives the composer back, and the keys stay with nobody", async ({
  shell,
}) => {
  const cat = await runLine(shell, "cat");
  await output(cat).click();
  const keys = shell.getByRole("toolbar", { name: "Keys" });
  await expect(keys).toBeVisible();

  await startFreshSession(shell);
  await expect(keys).toBeHidden();
  await closeCurrentSession(shell);
  await closeSettings(shell);

  await expect(status(cat)).toContainText("Running");
  await expect(keys).toBeHidden();
  await cat.getByRole("button", { name: "Interrupt" }).click();
  await expect(status(cat)).not.toContainText("Running");
});

test("the suggestions open when the program with the keys ends by itself", async ({
  shell,
  isMobile,
}) => {
  test.skip(!isMobile, "only the tap composer folds");
  const reading = await runLine(shell, "read x; echo got $x");
  await composer(shell).getByRole("button", { name: "Keyboard", pressed: true }).click();
  const suggestions = composer(shell).getByRole("region", { name: "Suggestions" });
  await composer(shell).getByRole("button", { name: "Hide the suggestions" }).click();
  await expect(suggestions).toBeHidden();

  await output(reading).click();
  const keys = shell.getByRole("toolbar", { name: "Keys" });
  await keys.getByRole("button", { name: "Enter" }).click();
  await expect(status(reading).getByLabel("exit 0")).toBeVisible();
  await expect(keys).toBeHidden();
  await expect(suggestions).toBeVisible();
});

test("the composer comes back when a reconnect no longer lists the program with the keys", async ({
  shell,
}) => {
  let forgetsBlocks = false;
  let drop = async () => {};
  await shell.routeWebSocket(/./, (socket) => {
    const server = socket.connectToServer();
    server.onMessage((message) => socket.send(forgetsBlocks ? withoutBlocks(message) : message));
    drop = async () => {
      await server.close();
      await socket.close();
    };
  });
  await shell.reload();
  const reading = await runLine(shell, "read x");
  await output(reading).click();
  const keys = shell.getByRole("toolbar", { name: "Keys" });
  await expect(keys).toBeVisible();

  forgetsBlocks = true;
  await drop();
  await expect(reading).toBeHidden({ timeout: 15_000 });
  await expect(keys).toBeHidden();
  await expect(composer(shell)).toBeVisible();
});

function withoutBlocks(message: string | Buffer): string {
  const parsed = JSON.parse(message.toString());
  return JSON.stringify(parsed.type === "sessionAttached" ? { ...parsed, blocks: [] } : parsed);
}

test("two blocks run side by side", async ({ shell }) => {
  const slow = await runLine(shell, "sleep 3; echo first");
  const quick = await runLine(shell, "sleep 1; echo second");
  await expect(status(slow)).toContainText("Running");
  await expect(status(quick)).toContainText("Running");
  await expect(output(quick)).toHaveText("second", { timeout: 5000 });
  await expect(status(slow)).toContainText("Running");
  await expect(output(slow)).toHaveText("first", { timeout: 5000 });
});

test("a reload replays the blocks and keeps a running one live", async ({ shell }) => {
  const before = await runLine(shell, "echo before");
  await expect(output(before)).toHaveText("before");
  const sleeping = await runLine(shell, "echo started; sleep 30");
  await expect(output(sleeping)).toContainText("started");

  await shell.reload();
  await expect(connectionStatus(shell)).toHaveText("Connected");

  await expect(output(block(shell, "echo before"))).toHaveText("before");
  const replayed = block(shell, "echo started; sleep 30");
  await expect(output(replayed)).toContainText("started");
  await expect(status(replayed)).toContainText("Running");
  await replayed.getByRole("button", { name: "Interrupt" }).click();
  await expect(status(replayed)).toContainText(/SIGINT|130/);
});

test("colours survive in a finished block", async ({ shell }) => {
  const red = await runLine(shell, "printf '\\033[31mred\\033[0m plain\\n'");
  await expect(status(red).getByLabel("exit 0")).toBeVisible();
  const word = output(red).getByText("red", { exact: true });
  await expect(word).toHaveAttribute("style", "color: var(--ansi-1);");
  await expect(output(red)).toHaveText("red plain");
  await runLine(shell, "ls -la /");
  await screenshot(shell, "blocks");
});

test("a long output is folded to its last lines", async ({ shell }) => {
  const long = await runLine(shell, "seq 1 100");
  const firstLine = output(long).getByText("1", { exact: true });
  await expect(output(long).getByText("100", { exact: true })).toBeVisible();
  await expect(firstLine).toHaveCount(0);
  const showAll = long.getByRole("button", { name: "Show all 100 lines (80 hidden)" });
  await showAll.click();
  await expect(firstLine).toBeVisible();
  await expect(long.getByRole("button", { name: "Show only the last lines" })).toBeVisible();
});

test("a full-screen program takes the viewport and gives it back", async ({ shell }) => {
  const less = await runLine(shell, "seq 1 500 | less");
  const keys = shell.getByRole("toolbar", { name: "Keys" });
  await expect(keys).toBeVisible();
  await expect(less.getByRole("button", { name: "Leave full screen" })).toBeVisible();
  const viewport = shell.viewportSize()!;
  const box = (await less.boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(viewport.width - 1);
  expect(box.y).toBeLessThanOrEqual(1);
  await expect(output(less)).toContainText("12345678910");
  await screenshot(shell, "full-screen");
  if (viewport.width < 720) {
    await expect(bar(shell)).toBeHidden();
    const leave = await edgesOf(less.getByRole("button", { name: "Leave full screen" }));
    expect(leave.top).toBeGreaterThanOrEqual((await edgesOf(output(less))).bottom);
    expect(leave.bottom).toBeLessThanOrEqual((await edgesOf(keys)).top);
    expect((await edgesOf(keys)).bottom).toBeCloseTo(viewport.height, 0);
  }

  await keys.getByRole("button", { name: "Page down" }).click();
  await expect(output(less)).not.toContainText("12345678910");
  await shell.keyboard.press("q");
  await expect(status(less).getByLabel("exit 0")).toBeVisible();
  await expect(keys).toBeHidden();
  await expect(bar(shell)).toBeVisible();
  const after = (await less.boundingBox())!;
  expect(after.y).toBeGreaterThan(1);
});

test("a program that ends on its own screen leaves the bar and the composer", async ({ shell }) => {
  const ended = await runLine(shell, "printf '\\033[?1049hgone'");
  await expect(status(ended).getByLabel("exit 0")).toBeVisible();
  await expect(bar(shell)).toBeVisible();
  await expect(composer(shell)).toBeVisible();
  await expect(shell.getByRole("toolbar", { name: "Keys" })).toBeHidden();
});

test("a program that takes the whole screen leaves the others their size", async ({ shell }) => {
  const line = "trap 'echo resized' WINCH; echo ready; while sleep 0.2; do :; done";
  const other = await runLine(shell, line);
  await expect(output(other)).toContainText("ready");
  const less = await runLine(shell, "seq 1 500 | less");
  await expect(less.getByRole("button", { name: "Leave full screen" })).toBeVisible();
  await expect(output(less)).toContainText("12345678910");
  await shell.waitForTimeout(600);
  await expect(output(other)).not.toContainText("resized");
  await shell.keyboard.press("q");
  await expect(status(less).getByLabel("exit 0")).toBeVisible();
  await other.getByRole("button", { name: "Interrupt" }).click();
  await expect(status(other)).not.toContainText("Running");
});

test("a block's actions copy, put back and remove", async ({ shell }) => {
  const hello = await runLine(shell, "echo copied");
  await expect(output(hello)).toHaveText("copied");

  await hello.getByRole("button", { name: "Block actions" }).click();
  await hello.getByRole("menuitem", { name: "Copy the output" }).click();
  await expect(shell.getByRole("status").filter({ hasText: "Copied the output." })).toBeVisible();
  expect(await shell.evaluate(() => navigator.clipboard.readText())).toBe("copied");

  await hello.getByRole("button", { name: "Block actions" }).click();
  await hello.getByRole("menuitem", { name: "Run again" }).click();
  await expect(shell.getByRole("article", { name: "echo copied" })).toHaveCount(2);

  await hello.getByRole("button", { name: "Block actions" }).click();
  await hello.getByRole("menuitem", { name: "Remove" }).click();
  await expect(shell.getByRole("article", { name: "echo copied" })).toHaveCount(1);
});

test("a line put back drops the text that was being written for another line", async ({
  shell,
}) => {
  const ran = await runLine(shell, "echo first");
  const commandLine = composer(shell).getByRole("combobox", { name: "Command line" });
  await commandLine.fill("git commit -m ");
  await composer(shell).getByRole("button", { name: "Keyboard", pressed: true }).click();
  await composer(shell).getByRole("button", { name: "Text" }).click();
  const text = composer(shell).getByRole("textbox", { name: "Text", exact: true });
  await text.fill("Fix the typo");

  await ran.getByRole("button", { name: "Block actions" }).click();
  await ran.getByRole("menuitem", { name: "Edit in the composer" }).click();
  await expect(composer(shell).getByRole("button", { name: "first, argument" })).toBeVisible();
  await expect(text).toBeHidden();
});

test("a word tapped in the output goes to the command line", async ({ shell }) => {
  const printed = await runLine(shell, "echo src/web/main.ts:12:5");
  await expect(output(printed)).toHaveText("src/web/main.ts:12:5");
  const commandLine = composer(shell).getByRole("combobox", { name: "Command line" });
  await commandLine.fill("echo picked");
  const picked = shell.getByRole("group", { name: "Picked word" });
  const wordIsLit = () => shell.evaluate(() => CSS.highlights.has("picked-word"));

  const box = (await output(printed).boundingBox())!;
  await output(printed).click({ position: { x: box.width - 40, y: box.height / 2 } });
  await expect(picked).toBeHidden();
  expect(await wordIsLit()).toBe(false);

  await output(printed)
    .getByText("src/web/main.ts:12:5")
    .click({ position: { x: 30, y: 8 } });
  await expect(
    picked.getByRole("button", { name: "src/web/main.ts:12:5", pressed: true }),
  ).toBeVisible();
  await expect(picked.getByRole("button", { name: "12", exact: true })).toBeVisible();
  await expect(picked.getByRole("button", { name: "5", exact: true })).toBeVisible();
  await expect(picked.getByRole("link", { name: "Open" })).toBeHidden();
  expect(await wordIsLit()).toBe(true);
  await expect(shell.getByRole("button", { name: "Jump to the latest" })).toBeHidden();
  await screenshot(shell, "picked-word");

  await picked.getByRole("button", { name: "src/web/main.ts", exact: true }).click();
  await picked.getByRole("button", { name: "Add to line" }).click();
  await expect(picked).toBeHidden();
  expect(await wordIsLit()).toBe(false);
  await expect(commandLine).toHaveValue("echo picked src/web/main.ts ");

  await composer(shell).getByRole("button", { name: "Run" }).click();
  await expect(output(block(shell, "echo picked src/web/main.ts"))).toHaveText(
    "picked src/web/main.ts",
  );

  const link = await runLine(shell, "echo https://example.com/a");
  await output(link)
    .getByText("https://example.com/a")
    .click({ position: { x: 30, y: 8 } });
  await expect(picked.getByRole("link", { name: "Open" })).toHaveAttribute(
    "href",
    "https://example.com/a",
  );
  await picked.getByRole("button", { name: "Copy" }).click();
  await expect(shell.getByRole("status").filter({ hasText: "Copied the word." })).toBeVisible();
  expect(await shell.evaluate(() => navigator.clipboard.readText())).toBe("https://example.com/a");
  await expect(picked).toBeHidden();
});

test("a picked line stays in view, and a selection picks nothing", async ({ shell, isMobile }) => {
  const rows = await runLine(shell, "seq -f row-%g 1 40");
  const picked = shell.getByRole("group", { name: "Picked word" });
  const jump = shell.getByRole("button", { name: "Jump to the latest" });
  const wordIsLit = () => shell.evaluate(() => CSS.highlights.has("picked-word"));
  const row = (number: number) => output(rows).getByText(`row-${number}`, { exact: true });

  await (isMobile ? row(40).tap() : row(40).click());
  await expect(picked.getByRole("button", { name: "row-40" })).toBeVisible();
  await expect(row(40)).toBeInViewport({ ratio: 1 });
  await expect(jump).toBeHidden();
  await picked.getByRole("button", { name: "Close" }).click();
  await expect(picked).toBeHidden();

  await row(38).dblclick({ position: { x: 8, y: 8 } });
  await expect(picked.getByRole("button", { name: "row-38" })).toBeVisible();
  expect(await shell.evaluate(() => getSelection()!.toString())).toBe("row");
  await picked.getByRole("button", { name: "Close" }).click();
  await row(37).click();
  expect(await wordIsLit()).toBe(false);
  await row(37).click();
  await expect(picked.getByRole("button", { name: "row-37" })).toBeVisible();
  await picked.getByRole("button", { name: "Close" }).click();

  await output(await runLine(shell, "seq 101 140")).hover();
  await shell.mouse.wheel(0, -2000);
  await expect(jump).toBeVisible();
  await expect(row(1)).toBeInViewport();
  const lowest = await lowestRowAbove(jump);
  await row(lowest).click();
  await expect(picked.getByRole("button", { name: `row-${lowest}` })).toBeVisible();
  await expect(row(lowest)).toBeInViewport({ ratio: 1 });
  const rowBox = (await row(lowest).boundingBox())!;
  const jumpBox = (await jump.boundingBox())!;
  expect(rowBox.y + rowBox.height).toBeLessThanOrEqual(jumpBox.y);

  async function lowestRowAbove(button: Locator): Promise<number> {
    const top = (await button.boundingBox())!.y;
    for (let number = 40; number > 1; number--) {
      const box = await row(number).boundingBox();
      if (box && box.y + box.height < top) return number;
    }
    throw new Error("no row above the button");
  }
});

test("a tap on a word folds the suggestions and leaves the word in view", async ({
  shell,
  isMobile,
}) => {
  test.skip(!isMobile, "only the tap composer folds");
  const rows = await runLine(shell, "seq -f row-%g 1 40");
  await composer(shell).getByRole("button", { name: "Keyboard", pressed: true }).click();
  const suggestions = composer(shell).getByRole("region", { name: "Suggestions" });
  const unfold = composer(shell).getByRole("button", { name: "Write a command" });
  const picked = shell.getByRole("group", { name: "Picked word" });
  const row = (number: number) => output(rows).getByText(`row-${number}`, { exact: true });
  await expect(suggestions).toBeVisible();

  await row(39).tap();
  await expect(picked.getByRole("button", { name: "row-39" })).toBeVisible();
  await expect(suggestions).toBeHidden();
  await expect(row(39)).toBeInViewport({ ratio: 1 });
  await screenshot(shell, "picked-word-folded");
  await picked.getByRole("button", { name: "Add to line" }).tap();
  await expect(picked).toBeHidden();
  await expect(suggestions).toBeHidden();
  await expect(unfold).toBeFocused();

  await row(38).tap();
  await picked.getByRole("button", { name: "Add to line" }).tap();
  await expect(unfold).toHaveAccessibleDescription("row-39 row-38");
});

test("a word of a line taller than the list stays in view when it is picked", async ({ shell }) => {
  const tall = await runLine(shell, "echo first $(seq -f word-%g 1 1500) last");
  await expect(status(tall).getByLabel("exit 0")).toBeVisible();
  const picked = shell.getByRole("group", { name: "Picked word" });
  const line = output(tall).getByText("first word-1 word-2");
  const litIsInView = () =>
    shell.evaluate(() => {
      const [lit] = CSS.highlights.get("picked-word")!;
      const word = (lit as Range).getBoundingClientRect();
      const list = document.querySelector(".list")!.getBoundingClientRect();
      return word.top >= list.top && word.bottom <= list.bottom;
    });

  const box = (await line.boundingBox())!;
  await line.click({ position: { x: 12, y: box.height - 8 } });
  await expect(picked).toBeVisible();
  await expect.poll(litIsInView).toBe(true);

  await line.click({ position: { x: 12, y: 8 } });
  await expect(picked.getByRole("button", { name: "first" })).toBeVisible();
  await expect.poll(litIsInView).toBe(true);
});

test("an unfinished line takes no word, and the open menu leaves the row free", async ({
  shell,
}) => {
  const printed = await runLine(shell, "echo target");
  await expect(output(printed)).toHaveText("target");
  await runLine(shell, "seq 1 25");
  const commandLine = composer(shell).getByRole("combobox", { name: "Command line" });
  const picked = shell.getByRole("group", { name: "Picked word" });
  const menu = composer(shell).getByRole("listbox", { name: "Suggestions" });

  await commandLine.fill("ec");
  await expect(menu).toBeVisible();
  await output(printed).getByText("target").click();
  await expect(picked).toBeVisible();
  await expect(menu).toBeHidden();

  await commandLine.fill('echo "open');
  await picked.getByRole("button", { name: "Add to line" }).click();
  await expect(
    shell.getByRole("status").filter({ hasText: "Could not add the word" }),
  ).toBeVisible();
  await expect(commandLine).toHaveValue('echo "open');
  await expect(picked).toBeVisible();

  await commandLine.fill("echo");
  await commandLine.press("Escape");
  await picked.getByRole("button", { name: "Add to line" }).click();
  await expect(commandLine).toHaveValue("echo target ");
});

test("a line run from a block or from Files closes the row", async ({ shell }) => {
  const printed = await runLine(shell, "echo target");
  const picked = shell.getByRole("group", { name: "Picked word" });
  const wordIsLit = () => shell.evaluate(() => CSS.highlights.has("picked-word"));
  const word = output(printed).getByText("target");

  await word.click();
  await expect(picked).toBeVisible();
  await printed.getByRole("button", { name: "Block actions" }).click();
  await printed.getByRole("menuitem", { name: "Run again" }).click();
  await expect(shell.getByRole("article", { name: "echo target" })).toHaveCount(2);
  await expect(picked).toBeHidden();
  expect(await wordIsLit()).toBe(false);

  await word.click();
  await expect(picked).toBeVisible();
  await shell.getByRole("button", { name: "Files" }).click();
  const files = shell.getByRole("dialog", { name: "Files" });
  await files.getByRole("button", { name: "Up one folder" }).click();
  await files.getByRole("button", { name: "cd here" }).click();
  await expect(shell.getByRole("article", { name: /^cd / })).toHaveCount(1);
  await expect(picked).toBeHidden();
  expect(await wordIsLit()).toBe(false);
});

test("a word added while a program has the keys leaves the suggestions folded", async ({
  shell,
  isMobile,
}) => {
  test.skip(!isMobile, "only the tap composer folds");
  const printed = await runLine(shell, "echo target");
  const cat = await runLine(shell, "cat");
  await composer(shell).getByRole("button", { name: "Keyboard", pressed: true }).click();
  await output(cat).click();
  await expect(shell.getByRole("toolbar", { name: "Keys" })).toBeVisible();
  const picked = shell.getByRole("group", { name: "Picked word" });

  await output(printed).getByText("target").tap();
  await picked.getByRole("button", { name: "Add to line" }).tap();
  await expect(picked).toBeHidden();
  const unfold = composer(shell).getByRole("button", { name: "Write a command" });
  await expect(unfold).toHaveAccessibleDescription("target");
  await expect(unfold).toBeFocused();
  await expect(composer(shell).getByRole("region", { name: "Suggestions" })).toBeHidden();

  await cat.getByRole("button", { name: "Interrupt" }).click();
  await expect(status(cat)).not.toContainText("Running");
});

test("the list follows new blocks after a pager has waited", async ({ shell }) => {
  await runLine(
    shell,
    'cd "$(mktemp -d)" && git init -q -b main && for i in $(seq 1 40); do git -c user.name=walk -c user.email=walk@localhost commit -q --allow-empty -m "commit $i"; done',
  );
  await runLine(shell, "seq 1 30");
  const log = await runLine(shell, "git log");
  const pagerKeys = log.getByRole("toolbar", { name: "Pager keys" });
  await pagerKeys.getByRole("button", { name: "q" }).click();
  await expect(status(log).getByLabel("exit 0")).toBeVisible();

  const next = await runLine(shell, "seq 1 20");
  await expect(output(next).getByText("20", { exact: true })).toBeInViewport();
  await expect(shell.getByRole("button", { name: "Jump to the latest" })).toBeHidden();

  await output(next).hover();
  await shell.mouse.wheel(0, -600);
  await shell.getByRole("button", { name: "Jump to the latest" }).click();
  await expect(output(next).getByText("20", { exact: true })).toBeInViewport();
});

test("Page Up from a block's button stops the list following new output", async ({ shell }) => {
  await runLine(shell, "seq 1 80");
  const ticking = await runLine(shell, "for i in $(seq 1 600); do echo tick $i; sleep 0.05; done");
  await expect(output(ticking)).toContainText("tick 60");

  await ticking.getByRole("button", { name: "Interrupt" }).focus();
  await shell.keyboard.press("PageUp");
  await expect(shell.getByRole("button", { name: "Jump to the latest" })).toBeVisible();
  await expect(output(ticking)).toContainText("tick 100");
  await expect(shell.getByRole("button", { name: "Jump to the latest" })).toBeVisible();

  await ticking.getByRole("button", { name: "Interrupt" }).click();
  await expect(status(ticking)).not.toContainText("Running");
});

test("the list stays at the latest output through scrolls the layout makes", async ({
  shell,
  isMobile,
}) => {
  test.skip(!isMobile, "the tap composer's heights are the phone's");
  await runLine(shell, "seq 1 60");
  await runLine(shell, "seq 101 160");
  const last = await runLine(shell, "echo last");
  await expect(status(last).getByLabel("exit 0")).toBeVisible();
  const followsTheLatest = async () => {
    await expect(output(last).getByText("last", { exact: true })).toBeInViewport();
    await expect(shell.getByRole("button", { name: "Jump to the latest" })).toBeHidden();
  };
  await followsTheLatest();

  await composer(shell).getByRole("button", { name: "Keyboard", pressed: true }).click();
  const suggestions = composer(shell).getByRole("region", { name: "Suggestions" });
  const filter = suggestions.getByRole("textbox", { name: "Filter or type a word" });
  await expect(filter).toBeVisible();
  await followsTheLatest();

  await last.getByRole("button", { name: "Block actions" }).click();
  await expect(shell.getByRole("menu")).toBeVisible();
  await followsTheLatest();
  await shell.keyboard.press("Escape");
  await expect(shell.getByRole("menu")).toBeHidden();
  await followsTheLatest();

  await filter.fill("ls");
  await followsTheLatest();
  await suggestions.getByRole("listitem").getByRole("button", { name: "ls", exact: true }).click();
  const chips = composer(shell).getByRole("group", { name: "Command line" });
  await expect(chips.getByRole("button", { name: /^ls, / })).toBeVisible();
  await followsTheLatest();
  await filter.fill("--h");
  await followsTheLatest();
  await composer(shell).getByRole("button", { name: "Clear line" }).click();
  await expect(suggestions.getByRole("heading", { name: /^Commands/ })).toBeVisible();
  await followsTheLatest();

  await scrollTheListAsTheLayoutDoes(shell);
  await expect(shell.getByRole("button", { name: "Jump to the latest" })).toBeHidden();
  const after = await runLine(shell, "echo after");
  await expect(output(after).getByText("after", { exact: true })).toBeInViewport();
  await expect(shell.getByRole("button", { name: "Jump to the latest" })).toBeHidden();
});

test("a line longer than the screen unwraps and scrolls sideways", async ({ shell }) => {
  const short = await runLine(shell, "echo short");
  await expect(output(short)).toHaveText("short");
  await expect(short.getByRole("button", { name: "Unwrap long lines" })).toHaveCount(0);

  const long = await runLine(shell, "seq -s, 1 200");
  await expect(status(long).getByLabel("exit 0")).toBeVisible();
  const line = output(long).getByText(/^1,2,3,.*,199,200$/);
  await expect(line).toBeVisible();
  const unwrap = long.getByRole("button", { name: "Unwrap long lines", exact: true });
  const wrap = long.getByRole("button", { name: "Wrap long lines", exact: true });
  const screenWidth = shell.viewportSize()!.width;
  const widthOfTheLine = async () => (await line.boundingBox())!.width;
  const startOfTheLine = async () => (await line.boundingBox())!.x;
  expect(await widthOfTheLine()).toBeLessThanOrEqual(screenWidth);

  await unwrap.click();
  await expect(wrap).toHaveAttribute("aria-pressed", "true");
  await expect(unwrap).toHaveCount(0);
  await expect.poll(widthOfTheLine).toBeGreaterThan(screenWidth);
  expect(await shell.evaluate(() => document.documentElement.scrollWidth)).toBe(screenWidth);
  expect((await long.boundingBox())!.width).toBeLessThanOrEqual(screenWidth);
  expect(await startOfTheLine()).toBeGreaterThanOrEqual(0);
  await screenshot(shell, "unwrapped");

  await output(long).hover({ position: { x: 20, y: 8 } });
  await shell.mouse.wheel(600, 0);
  await expect.poll(startOfTheLine).toBeLessThan(0);
  expect(await shell.evaluate(() => document.documentElement.scrollWidth)).toBe(screenWidth);

  await wrap.click();
  await expect.poll(widthOfTheLine).toBeLessThanOrEqual(screenWidth);
  await expect(unwrap).toBeVisible();
  await expect(wrap).toHaveCount(0);
});

test("a sideways scroll in an unwrapped output leaves the list at the latest", async ({
  shell,
  isMobile,
}) => {
  await runLine(shell, "seq 1 60");
  await runLine(shell, "seq 101 160");
  const long = await runLine(shell, "seq -s, 1 200");
  await long.getByRole("button", { name: "Unwrap long lines", exact: true }).click();
  const line = output(long).getByText(/^1,2,3,.*,199,200$/);
  const { x, y } = await boxOnceStill(line);

  if (isMobile) await swipeLeft(shell, { x: x + 300, y: y + 8 }, 200);
  else {
    await shell.mouse.move(x + 300, y + 8);
    await shell.mouse.wheel(200, 0);
  }
  await expect.poll(async () => (await line.boundingBox())!.x).toBeLessThan(0);

  await scrollTheListAsTheLayoutDoes(shell);
  await expect(shell.getByRole("button", { name: "Jump to the latest" })).toBeHidden();
});

test("Shift and Space in an unwrapped output stop the list following", async ({ shell }) => {
  await runLine(shell, "seq 1 60");
  await runLine(shell, "seq 101 160");
  const long = await runLine(shell, "seq -s, 1 200");
  await long.getByRole("button", { name: "Unwrap long lines", exact: true }).click();
  await shell.keyboard.press("Tab");
  await shell.keyboard.press("Tab");
  await shell.keyboard.press("Shift+Space");
  await expect(shell.getByRole("button", { name: "Jump to the latest" })).toBeVisible();
});

test("the text size is a setting the browser keeps, and old output follows it", async ({
  shell,
}) => {
  const fontSizeOf = (words: Locator) =>
    words.evaluate((element) => getComputedStyle(element).fontSize);
  const rowsOf = (words: Locator) => words.evaluate((element) => element.getClientRects().length);
  const textSize = settings(shell).getByRole("group", { name: "Text size" });
  const smaller = textSize.getByRole("button", { name: "Smaller text" });
  const columns = async () =>
    Number(/^Size \d+, (\d+) columns$/.exec(await textSize.getByRole("status").innerText())![1]);

  await openSettings(shell);
  await expect(textSize.getByRole("status")).toHaveText(/^Size 13, \d+ columns$/);
  const columnsAt13 = await columns();
  await closeSettings(shell);

  const threeTooLong = `seq -f %0${columnsAt13 + 3}g 7 7`;
  const wide = await runLine(shell, threeTooLong);
  await expect(status(wide).getByLabel("exit 0")).toBeVisible();
  const digits = output(wide).getByText(/^0+7$/);
  expect(await fontSizeOf(digits)).toBe("13px");
  expect(await rowsOf(digits)).toBe(2);

  await openSettings(shell);
  await smaller.click();
  await smaller.click();
  await smaller.click();
  await expect(textSize.getByRole("status")).toHaveText(/^Size 10, \d+ columns$/);
  await expect(smaller).toHaveAttribute("aria-disabled", "true");
  await expect(smaller).toBeFocused();
  await expect.poll(columns).toBeGreaterThan(columnsAt13 + 3);
  const columnsAt10 = await columns();
  await screenshot(shell, "text-size");
  await closeSettings(shell);

  expect(await fontSizeOf(digits)).toBe("10px");
  await expect.poll(() => rowsOf(digits)).toBe(1);
  const size = await runLine(shell, "stty size");
  await expect(output(size).getByText(new RegExp(`^\\d+ ${columnsAt10}$`))).toBeVisible();

  await shell.reload();
  await expect(connectionStatus(shell)).toHaveText("Connected");
  const replayed = output(block(shell, threeTooLong)).getByText(/^0+7$/);
  expect(await fontSizeOf(replayed)).toBe("10px");
  expect(await rowsOf(replayed)).toBe(1);
});

test("a running program gets the columns of a new text size, from another session too", async ({
  shell,
}) => {
  const textSize = settings(shell).getByRole("group", { name: "Text size" });
  const chooseAndReadColumns = async (button: string, size: number) => {
    await textSize.getByRole("button", { name: button }).click();
    const now = textSize.getByRole("status");
    await expect(now).toHaveText(new RegExp(`^Size ${size}, \\d+ columns$`));
    return Number(/(\d+) columns/.exec(await now.innerText())![1]);
  };
  const reading = "read x; stty size; read x; stty size";
  const sizeLine = (columns: number) =>
    output(block(shell, reading)).getByText(new RegExp(`^\\d+ ${columns}$`));
  const pressEnterInTheProgram = async () => {
    await output(block(shell, reading)).click();
    await shell.keyboard.press("Enter");
  };
  await runLine(shell, reading);

  await openSettings(shell);
  const columnsAt14 = await chooseAndReadColumns("Larger text", 14);
  await closeSettings(shell);
  await pressEnterInTheProgram();
  await expect(sizeLine(columnsAt14)).toBeVisible();

  await startFreshSession(shell);
  await openSettings(shell);
  const columnsAt16 = await chooseAndReadColumns("Larger text", 16);
  expect(columnsAt16).toBeLessThan(columnsAt14);
  await closeSettings(shell);
  await closeCurrentSession(shell);
  await closeSettings(shell);
  await pressEnterInTheProgram();
  await expect(sizeLine(columnsAt16)).toBeVisible();
});

async function scrollTheListAsTheLayoutDoes(page: Page): Promise<void> {
  await page.getByRole("region", { name: "Blocks" }).evaluate(async (blocks) => {
    blocks.closest(".list")!.scrollTop -= 40;
    await new Promise((frame) => requestAnimationFrame(() => requestAnimationFrame(frame)));
  });
}

async function boxOnceStill(shown: Locator): Promise<{ x: number; y: number }> {
  let before = await shown.boundingBox();
  await expect(async () => {
    await shown.evaluate(
      () => new Promise((frame) => requestAnimationFrame(() => requestAnimationFrame(frame))),
    );
    const now = await shown.boundingBox();
    const isStill = now !== null && now.x === before?.x && now.y === before.y;
    before = now;
    expect(isStill).toBe(true);
  }).toPass();
  return before!;
}

async function swipeLeft(page: Page, from: { x: number; y: number }, by: number): Promise<void> {
  const devtools = await page.context().newCDPSession(page);
  const touch = (
    type: "touchStart" | "touchMove" | "touchEnd",
    touchPoints: { x: number; y: number }[],
  ) => devtools.send("Input.dispatchTouchEvent", { type, touchPoints });
  await touch("touchStart", [from]);
  for (let moved = 20; moved <= by; moved += 20) {
    await touch("touchMove", [{ x: from.x - moved, y: from.y }]);
  }
  await touch("touchEnd", []);
  await devtools.detach();
}

function litText(shown: Locator) {
  return shown.evaluate(() => {
    const [lit] = CSS.highlights.get("found-text") ?? [];
    return lit instanceof Range ? lit.toString() : undefined;
  });
}

function litLine(shown: Locator) {
  return shown.evaluate((element) => {
    const [lit] = CSS.highlights.get("found-text") ?? [];
    if (!(lit instanceof Range) || !element.contains(lit.startContainer)) return undefined;
    return lit.startContainer.parentElement?.closest(".line")?.textContent;
  });
}

function isInTheList(shown: Locator, text: string) {
  return shown.evaluate((element, wanted) => {
    const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = texts.nextNode(); node !== null; node = texts.nextNode()) {
      const at = node.textContent?.indexOf(wanted) ?? -1;
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + wanted.length);
      const box = range.getBoundingClientRect();
      const list = document.querySelector(".list")!.getBoundingClientRect();
      return (
        box.top >= list.top &&
        box.bottom <= list.bottom &&
        box.left >= list.left &&
        box.right <= list.right
      );
    }
    return false;
  }, text);
}

test("text found in a block's output is shown where it is", async ({ shell, isMobile }) => {
  const counted = await runLine(shell, "seq -f line-%g 1 300");
  await expect(status(counted).getByLabel("exit 0")).toBeVisible();
  if (isMobile) {
    await composer(shell).getByRole("button", { name: "Keyboard", pressed: true }).click();
  }
  const tapSuggestions = composer(shell).getByRole("region", { name: "Suggestions" });
  const typedSuggestions = composer(shell).getByRole("listbox", { name: "Suggestions" });
  const actions = counted.getByRole("button", { name: "Block actions" });
  const findItem = counted.getByRole("menuitem", { name: "Find in the output" });
  const find = shell.getByRole("dialog", { name: "Find in the output" });
  const textToFind = find.getByRole("searchbox", { name: "Text to find" });
  const jump = shell.getByRole("button", { name: "Jump to the latest" });
  const showAll = counted.getByRole("button", { name: "Show all 300 lines (280 hidden)" });
  const line150 = output(counted).getByText("line-150", { exact: true });
  const focusedText = () => shell.evaluate(() => document.activeElement?.textContent);

  if (isMobile) {
    await expect(tapSuggestions).toBeVisible();
  } else {
    await composer(shell).getByRole("combobox", { name: "Command line" }).fill("ec");
    await expect(typedSuggestions).toBeVisible();
  }
  await expect(showAll).toBeVisible();
  await expect(line150).toHaveCount(0);
  await expect(jump).toBeHidden();

  await actions.click();
  await findItem.click();
  await expect(textToFind).toBeFocused();
  await expect(find.getByRole("status")).toHaveText("300 lines");
  await textToFind.fill("LINE-15");
  await expect(find.getByRole("status")).toHaveText("11 of 300 lines");
  await expect(find.getByRole("listitem")).toHaveCount(11);
  const field = await edgesOf(textToFind);
  expect(await edgesOf(find.getByRole("button", { name: "Close find" }))).toEqual(field);
  await screenshot(shell, "find");

  await find.getByRole("button", { name: "line-150", exact: true }).click();
  await expect(find).toBeHidden();
  await expect(line150).toBeInViewport({ ratio: 1 });
  await expect.poll(() => litText(output(counted))).toBe("line-15");
  await expect.poll(() => litLine(output(counted))).toBe("line-150");
  await expect.poll(focusedText).toBe("line-150");
  await expect(jump).toBeVisible();
  await expect(isMobile ? tapSuggestions : typedSuggestions).toBeHidden();
  await screenshot(shell, "found-text");

  await actions.click();
  await findItem.click();
  await expect(textToFind).toHaveValue("LINE-15");
  await textToFind.press("Escape");
  await expect(find).toBeHidden();
  await expect(actions).toBeFocused();

  await actions.click();
  await findItem.click();
  await expect(textToFind).toHaveValue("LINE-15");
  await find.getByRole("button", { name: "Close find" }).click();
  await expect(find).toBeHidden();
  await expect(actions).toBeFocused();
  await expect.poll(() => litText(output(counted))).toBe("line-15");

  await counted.getByRole("button", { name: "Show only the last lines" }).click();
  await expect(showAll).toBeVisible();
  await expect.poll(() => litText(output(counted))).toBeUndefined();
});

test("text found far along a long line is brought into view, wrapped or not", async ({ shell }) => {
  const tall = await runLine(shell, "echo first $(seq -f word-%g 1 3000) last");
  await expect(status(tall).getByLabel("exit 0")).toBeVisible();
  const find = shell.getByRole("dialog", { name: "Find in the output" });
  const textToFind = find.getByRole("searchbox", { name: "Text to find" });
  const goToTheOnlyPlaceOf = async (text: string) => {
    await tall.getByRole("button", { name: "Block actions" }).click();
    await tall.getByRole("menuitem", { name: "Find in the output" }).click();
    await textToFind.fill(text);
    await expect(find.getByRole("status")).toHaveText("1 of 1 line");
    expect(await isInTheList(output(tall), text)).toBe(false);
    await textToFind.press("Enter");
    await expect(find).toBeHidden();
    await expect.poll(() => litText(output(tall))).toBe(text);
    await expect.poll(() => isInTheList(output(tall), text)).toBe(true);
  };

  await goToTheOnlyPlaceOf("word-1555");

  await tall.getByRole("button", { name: "Unwrap long lines", exact: true }).click();
  await goToTheOnlyPlaceOf("word-2900");
});

test("a key in the Find sheet is no scroll of the list behind it", async ({ shell }) => {
  await runLine(shell, "seq 1 40");
  const counted = await runLine(shell, "seq 2 40");
  await expect(status(counted).getByLabel("exit 0")).toBeVisible();
  await counted.getByRole("button", { name: "Block actions" }).click();
  await counted.getByRole("menuitem", { name: "Find in the output" }).click();
  const find = shell.getByRole("dialog", { name: "Find in the output" });

  await find.getByRole("searchbox", { name: "Text to find" }).press("Space");
  await shell.evaluate(async () => {
    document.querySelector(".list")!.scrollTop = 0;
    await new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn)));
  });

  await expect(shell.getByText("Jump to the latest")).toHaveCount(0);
  await find.getByRole("button", { name: "Close find" }).click();
});

test("on a short screen Find lists a line and shows it clear of the button to the latest", async ({
  shell,
}) => {
  const counted = await runLine(shell, "seq -f %049g_hit 1 100");
  await expect(status(counted).getByLabel("exit 0")).toBeVisible();
  await counted.getByRole("button", { name: "Block actions" }).click();
  await counted.getByRole("menuitem", { name: "Find in the output" }).click();
  const find = shell.getByRole("dialog", { name: "Find in the output" });
  const textToFind = find.getByRole("searchbox", { name: "Text to find" });
  await textToFind.fill("50_hit");

  await shell.setViewportSize({ width: 800, height: 190 });
  await expect.poll(() => shell.evaluate(() => innerHeight)).toBe(190);
  await expect(find.getByRole("listitem")).toBeInViewport({ ratio: 1 });
  await expect(find.getByRole("status")).toHaveText("1 of 100 lines");
  await screenshot(shell, "find-short");

  await textToFind.press("Enter");
  const jump = shell.getByRole("button", { name: "Jump to the latest" });
  const line = output(counted).getByText(/50_hit$/);
  await expect(jump).toBeVisible();
  await expect(line).toBeInViewport({ ratio: 1 });
  const lineBox = (await line.boundingBox())!;
  expect(lineBox.y + lineBox.height).toBeLessThanOrEqual((await jump.boundingBox())!.y);
});
