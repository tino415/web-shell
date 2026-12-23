import {
  block,
  composer,
  connectionStatus,
  expect,
  output,
  runLine,
  screenshot,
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

  await keys.getByRole("button", { name: "Page down" }).click();
  await expect(output(less)).not.toContainText("12345678910");
  await shell.keyboard.press("q");
  await expect(status(less).getByLabel("exit 0")).toBeVisible();
  await expect(keys).toBeHidden();
  const after = (await less.boundingBox())!;
  expect(after.y).toBeGreaterThan(1);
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

  await shell.getByRole("region", { name: "Blocks" }).evaluate(async (blocks) => {
    blocks.closest(".list")!.scrollTop -= 40;
    await new Promise((frame) => requestAnimationFrame(() => requestAnimationFrame(frame)));
  });
  await expect(shell.getByRole("button", { name: "Jump to the latest" })).toBeHidden();
  const after = await runLine(shell, "echo after");
  await expect(output(after).getByText("after", { exact: true })).toBeInViewport();
  await expect(shell.getByRole("button", { name: "Jump to the latest" })).toBeHidden();
});
