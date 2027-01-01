import type { Locator, Page } from "@playwright/test";
import {
  bar,
  chooseFromTheMenu,
  commandRow,
  composer,
  connectionStatus,
  edgesOf,
  expect,
  fingerOn,
  runLine,
  screenshot,
  status,
  test,
} from "./support";

const phone = { width: 412, height: 839 };

test.describe("a swipe across the keys picks the next word", () => {
  test("the letters of a command, then of its subcommand, and erase takes it back", async ({
    shell,
  }) => {
    await showTheKeys(shell);
    await screenshot(shell, "swipe-keys");
    const blocks = await shell.getByRole("article").count();

    await swipe(shell, "git");
    await expect(chips(shell)).toHaveText(["git"]);
    await expect(words(shell)).toHaveText(/^\s*or\s/);

    await swipe(shell, "comit");
    await expect(chips(shell)).toHaveText(["git", "commit"]);
    await expect(shell.getByRole("article")).toHaveCount(blocks);

    await tapKey(shell, "⌫");
    await expect(chips(shell)).toHaveText(["git"]);
    await expect(await lineWhenWriting(shell)).toHaveValue("git ");
  });

  test("the swiped word shows before the lift", async ({ shell }) => {
    await showTheKeys(shell);
    await swipe(shell, "git");
    await expect(chips(shell)).toHaveText(["git"]);

    await swipeWithoutLifting(shell, "comit");
    await expect(preview(shell)).toHaveText("commit");
    await expect(words(shell).locator(".word.first")).toHaveText("commit");
    await screenshot(shell, "swipe-keys-swiping");
    await shell.mouse.up();
    await expect(preview(shell)).toHaveCount(0);
    await expect(chips(shell)).toHaveText(["git", "commit"]);
    await expect(await lineWhenWriting(shell)).toHaveValue("git commit ");
  });

  test("taps narrow the words, and a tap on a word adds it", async ({ shell }) => {
    const madeARepository = await runLine(shell, 'cd "$(mktemp -d)" && git init -q');
    await expect(status(madeARepository).getByLabel("exit 0")).toBeVisible();
    await showTheKeys(shell);
    await swipe(shell, "git");
    await expect(chips(shell)).toHaveText(["git"]);
    await swipe(shell, "comit");
    await expect(chips(shell)).toHaveText(["git", "commit"]);

    for (const key of ["-", "-", "a"]) await tapKey(shell, key);
    const amend = words(shell).getByRole("button", { name: "--amend", exact: true });
    await expect(amend).toBeVisible();
    const offered = await words(shell).getByRole("button").allTextContents();
    expect(offered.filter((word) => !word.trim().startsWith("-"))).toEqual([]);
    await amend.click();
    await expect(chips(shell)).toHaveText(["git", "commit", "--amend"]);
  });

  test("a lift above the keys leaves the line as it is", async ({ shell }) => {
    await showTheKeys(shell);
    await swipeWithoutLifting(shell, "git");
    const { x, y } = (await keys(shell).boundingBox())!;
    await shell.mouse.move(x + 100, y - 80, { steps: 5 });
    await expect(words(shell)).toHaveText("Lift to cancel: the line stays as it is");
    await shell.mouse.up();
    await expect(words(shell).getByRole("button").first()).toBeVisible();
    await expect(chips(shell)).toHaveCount(0);
  });

  test("the keys open again after a reload", async ({ shell }) => {
    await showTheKeys(shell);
    await shell.reload();
    await expect(connectionStatus(shell)).toHaveText("Connected");
    await writeByTap(shell);
    await expect(keys(shell)).toBeVisible();
  });
});

test("the hide key folds the composer, and a tap on its row brings the keys back", async ({
  shell,
}) => {
  await showTheKeys(shell);
  await tapTheHideKey(shell);
  const folded = composer(shell).getByRole("button", { name: "Write a command" });
  await expect(folded.getByText("Tap to write a command", { exact: true })).toBeVisible();
  await expect(keys(shell)).toBeHidden();
  await screenshot(shell, "swipe-keys-hidden");
  await folded.click();
  await expect(keys(shell)).toBeVisible();

  await swipe(shell, "git");
  await expect(chips(shell)).toHaveText(["git"]);
  await tapTheHideKey(shell);
  await expect(folded.getByText("git", { exact: true })).toBeVisible();
  await folded.click();
  await expect(keys(shell)).toBeVisible();
  await expect(chips(shell)).toHaveText(["git"]);
  await expect(await lineWhenWriting(shell)).toHaveValue("git ");
});

test.describe("the keys on a phone", () => {
  test.skip(({ isMobile }) => !isMobile, "the slide and the sizes are the phone's");

  test("a finger that goes down on a key at the edge opens no slide list", async ({ shell }) => {
    await showTheKeys(shell);
    const finger = await fingerOn(shell);
    const p = (await key(shell, "p").boundingBox())!;
    const y = p.y + p.height / 2;
    await finger.down({ x: finger.width - 6, y });
    await finger.slideTo({ x: finger.width * 0.5, y });
    await expect(composer(shell).locator(".slide-picker .banner")).toHaveCount(0);
    await finger.takenAway();

    await finger.down({ x: finger.width - 6, y: finger.height * 0.3 });
    await finger.slideTo({ x: finger.width * 0.6, y: finger.height * 0.3 });
    await expect(composer(shell).locator(".slide-picker .banner")).toHaveCount(1);
    await finger.takenAway();
  });

  test("a finger that slides off the Menu button opens no slide list", async ({ shell }) => {
    await showTheKeys(shell);
    const menu = await edgesOf(shell.getByRole("button", { name: "Menu" }));
    const finger = await fingerOn(shell);
    const y = (menu.top + menu.bottom) / 2;
    await finger.down({ x: finger.width - 12, y });
    await finger.slideTo({ x: finger.width * 0.5, y });
    await expect(composer(shell).locator(".slide-picker .banner")).toHaveCount(0);
    await finger.takenAway();
  });

  test("a finger on the hide key touches nothing of what the keys covered", async ({ shell }) => {
    await runLine(shell, "seq -f 'a-word-that-reaches-the-right-edge-%030g' 1 60");
    await showTheKeys(shell);
    await tapTheHideKey(shell);
    await expect(keys(shell)).toBeHidden();
    await expect(shell.getByRole("group", { name: "Picked word" })).toBeHidden();
    await expect(composer(shell).getByRole("button", { name: "Write a command" })).toBeVisible();
  });

  test("Run and the last row of keys fit a small screen, and a low one shows the list", async ({
    shell,
  }) => {
    await showTheKeys(shell);
    await shell.setViewportSize({ width: 360, height: 640 });
    for (const seen of [
      composer(shell).getByRole("button", { name: "Run" }),
      key(shell, "."),
      key(shell, "space"),
      key(shell, "hide"),
    ]) {
      await expect(seen).toBeInViewport({ ratio: 1 });
    }
    await screenshot(shell, "swipe-keys-small");

    await shell.setViewportSize({ width: 800, height: 360 });
    await expect(keys(shell)).toHaveCount(0);
    await expect(suggestions(shell).getByRole("listitem").first()).toBeVisible();
    await expect(composer(shell).getByRole("button", { name: /^Show the / })).toHaveCount(0);

    await shell.setViewportSize(phone);
    await expect(keys(shell)).toBeVisible();
  });
});

test.describe("a swipe across the keys of the sheet picks the name", () => {
  test("Command opens the sheet with the keys, and a swipe fills the field and runs nothing", async ({
    shell,
  }) => {
    await openCommandWithTheKeys(shell);
    await expect(field(shell)).toHaveAttribute("inputmode", "none");
    await screenshot(shell, "swipe-names");

    await swipeWithoutLifting(shell, "scratch", sheetKeys(shell));
    await expect(markedRows(shell)).toHaveCount(1);
    await expect(sheetWords(shell).locator(".word.first")).toHaveText(
      await markedRows(shell).locator(".value").innerText(),
    );
    await expect(field(shell)).toHaveValue("");
    await shell.mouse.up();
    await expect(field(shell)).toHaveValue("scratch-buffer");
    await expect(field(shell)).toBeFocused();
    await expect(markedRows(shell)).toHaveCount(0);
    await expect(sheet(shell)).toBeVisible();
    await screenshot(shell, "swipe-names-picked");

    await shell.getByTestId("minibuffer-accept").click();
    await expect(sheet(shell)).toBeHidden();
    await expect(bar(shell)).toContainText("*scratch*");
  });

  test("the words of a row are swiped as well as its name", async ({ shell }) => {
    await openCommandWithTheKeys(shell);
    await swipe(shell, "kilbufer", sheetKeys(shell));
    await expect(field(shell)).toHaveValue("kill-buffer");
    await tapKey(shell, "⌫", sheetKeys(shell));
    await expect(field(shell)).toHaveValue("");

    await swipeWithoutLifting(shell, "close", sheetKeys(shell));
    await expect(markedRows(shell).locator(".value")).toHaveText("Close");
    await screenshot(shell, "swipe-names-swiping");
    await shell.mouse.up();
    await expect(field(shell)).toHaveValue("kill-buffer");
    await sheetWords(shell).getByRole("button", { name: "list-quit" }).click();
    await expect(field(shell)).toHaveValue("list-quit");
    await expect(field(shell)).toBeFocused();
    await expect(sheetWords(shell).getByRole("button", { name: "kill-buffer" })).toBeVisible();
  });

  test("taps narrow the names, and erase takes a swiped one back to them", async ({ shell }) => {
    await openCommandWithTheKeys(shell);
    for (const key of ["b", "u"]) await tapKey(shell, key, sheetKeys(shell));
    await expect(field(shell)).toHaveValue("bu");
    await expect(field(shell)).toBeFocused();
    await swipe(shell, "log", sheetKeys(shell));
    await expect(sheetWords(shell)).toHaveText("No listed name fits that swipe");
    await expect(field(shell)).toHaveValue("bu");

    await swipe(shell, "scratch", sheetKeys(shell));
    await expect(field(shell)).toHaveValue("scratch-buffer");
    await swipe(shell, "log", sheetKeys(shell));
    await expect(sheetWords(shell)).toHaveText(
      "No listed name fits that swipe. ⌫ takes the name back",
    );
    await tapKey(shell, "⌫", sheetKeys(shell));
    await expect(field(shell)).toHaveValue("bu");
    await tapKey(shell, "⌫", sheetKeys(shell));
    await expect(field(shell)).toHaveValue("b");
  });

  test("a lift above the keys leaves no row marked, and OK takes what the field holds", async ({
    shell,
  }) => {
    await openCommandWithTheKeys(shell);
    await field(shell).fill("list-buffers");
    await swipeWithoutLifting(shell, "list", sheetKeys(shell));
    await expect(markedRows(shell)).toHaveCount(1);
    const { x, y } = (await sheetKeys(shell).boundingBox())!;
    await shell.mouse.move(x + 100, y - 80, { steps: 5 });
    await expect(sheetWords(shell)).toHaveText("Lift to cancel: the field stays as it is");
    await expect(markedRows(shell)).toHaveCount(0);
    await shell.mouse.up();
    await expect(markedRows(shell)).toHaveCount(0);
    await expect(field(shell)).toHaveValue("list-buffers");
    await shell.getByTestId("minibuffer-accept").click();
    await expect(bar(shell)).toContainText("*Buffers*");
  });

  test("a cancelled swipe leaves the list where it was scrolled to", async ({ shell }) => {
    await openCommandWithTheKeys(shell);
    const list = sheet(shell).getByRole("listbox");
    await list.evaluate((scrolled) => (scrolled.scrollTop = -200));
    const before = await list.evaluate(({ scrollTop }) => scrollTop);
    expect(before).toBeLessThan(0);
    await swipeWithoutLifting(shell, "scratch", sheetKeys(shell));
    await expect(markedRows(shell)).toBeInViewport({ ratio: 1 });
    const { x, y } = (await sheetKeys(shell).boundingBox())!;
    await shell.mouse.move(x + 100, y - 80, { steps: 5 });
    await shell.mouse.up();
    await expect(markedRows(shell)).toHaveCount(0);
    expect(await list.evaluate(({ scrollTop }) => scrollTop)).toBe(before);
  });

  test("the first name lies on the field, and the up arrow marks it", async ({ shell }) => {
    await openCommandWithTheKeys(shell);
    const rows = sheet(shell).getByRole("option");
    expect(await rows.count()).toBeGreaterThanOrEqual(30);
    await expect(rows.first()).toBeInViewport({ ratio: 1 });
    const first = await edgesOf(rows.first());
    const second = await edgesOf(rows.nth(1));
    const promptLine = await edgesOf(sheet(shell).locator(".prompt-line"));
    expect(first.bottom).toBeCloseTo(promptLine.top, 0);
    expect(second.bottom).toBeCloseTo(first.top, 0);

    await shell.keyboard.press("ArrowUp");
    await expect(rows.first()).toHaveAttribute("aria-selected", "true");
    await shell.keyboard.press("ArrowUp");
    await expect(rows.nth(1)).toHaveAttribute("aria-selected", "true");
    await shell.keyboard.press("ArrowDown");
    await expect(rows.first()).toHaveAttribute("aria-selected", "true");
  });

  test("Cancel and OK lie under keys that a long list leaves their height", async ({
    shell,
    isMobile,
  }) => {
    await openCommandWithTheKeys(shell);
    const board = (await sheetKeys(shell).boundingBox())!;
    expect(board.height).toBe(184);
    if (isMobile) expect(board.width).toBe(412);
    for (const button of ["minibuffer-quit", "minibuffer-accept"]) {
      const shown = shell.getByTestId(button);
      await expect(shown).toBeInViewport({ ratio: 1 });
      expect((await edgesOf(shown)).top).toBeGreaterThanOrEqual(board.y + board.height);
    }
  });

  test("a prompt for a file keeps the phone's keyboard", async ({ shell }) => {
    await chooseFromTheMenu(shell, "Open a file");
    await expect(sheet(shell)).toContainText("Find file:");
    await expect(sheetKeys(shell)).toHaveCount(0);
    await expect(swipeSwitch(shell)).toHaveCount(0);
    expect(await field(shell).getAttribute("inputmode")).toBeNull();
  });

  test("Swipe puts the keys of the sheet away for good and leaves the shell's", async ({
    shell,
  }) => {
    await showTheKeys(shell);
    await openCommandWithTheKeys(shell);
    await swipeSwitch(shell).click();
    await expect(sheetKeys(shell)).toHaveCount(0);
    await expect(field(shell)).toBeFocused();
    expect(await field(shell).getAttribute("inputmode")).toBeNull();
    await screenshot(shell, "swipe-names-off");

    await shell.reload();
    await expect(connectionStatus(shell)).toHaveText("Connected");
    await writeByTap(shell);
    await expect(keys(shell)).toBeVisible();
    await commandRow(shell).getByRole("button", { name: "Command" }).click();
    await expect(swipeSwitch(shell)).toHaveAttribute("aria-pressed", "false");
    await expect(sheetKeys(shell)).toHaveCount(0);
  });

  test("the hide key puts the keys away for one prompt", async ({ shell }) => {
    await openCommandWithTheKeys(shell);
    await tapTheHideKey(shell, sheetKeys(shell));
    await expect(sheetKeys(shell)).toHaveCount(0);
    await expect(swipeSwitch(shell)).toHaveAttribute("aria-pressed", "false");
    await expect(field(shell)).toBeFocused();
    await expect(field(shell)).toHaveValue("");

    await swipeSwitch(shell).click();
    await expect(sheetKeys(shell)).toBeVisible();
    await tapTheHideKey(shell, sheetKeys(shell));
    await field(shell).fill("describe-function");
    await shell.getByTestId("minibuffer-accept").click();
    await expect(sheet(shell)).toContainText("Describe function:");
    await expect(sheetKeys(shell)).toBeVisible();
    await shell.getByTestId("minibuffer-quit").click();
    await commandRow(shell).getByRole("button", { name: "Command" }).click();
    await expect(sheetKeys(shell)).toBeVisible();
  });

  test("the keys take the place of a phone's keyboard that is up", async ({ shell, isMobile }) => {
    test.skip(!isMobile, "the keyboard is the phone's");
    await leaveTheWindowAHeightOf(shell, 500);
    await bar(shell).getByRole("button", { name: "Menu" }).click();
    await shell.getByRole("button", { name: "Run a command" }).click();
    await expect(field(shell)).toHaveAttribute("inputmode", "none");
    await expect(sheetKeys(shell)).toBeInViewport({ ratio: 1 });
    await expect(shell.getByTestId("minibuffer-accept")).toBeInViewport({ ratio: 1 });
  });

  test("a phone's keyboard that leaves no room for the keys gives way to them on Swipe", async ({
    shell,
    isMobile,
  }) => {
    test.skip(!isMobile, "the keyboard is the phone's");
    await leaveTheWindowAHeightOf(shell, 400);
    await bar(shell).getByRole("button", { name: "Menu" }).click();
    await shell.getByRole("button", { name: "Run a command" }).click();
    await expect(swipeSwitch(shell)).toHaveAttribute("aria-pressed", "false");
    await expect(sheetKeys(shell)).toHaveCount(0);
    expect(await field(shell).getAttribute("inputmode")).toBeNull();

    await swipeSwitch(shell).click();
    await expect(field(shell)).toHaveAttribute("inputmode", "none");
    await leaveTheWindowAHeightOf(shell, phone.height);
    await expect(sheetKeys(shell)).toBeInViewport({ ratio: 1 });
  });

  test("a swipe to the name the field holds takes the mark off another one", async ({ shell }) => {
    await openCommandWithTheKeys(shell);
    await field(shell).fill("yank");
    await expect(sheet(shell).getByRole("option")).toHaveCount(2);
    await shell.keyboard.press("ArrowUp");
    await shell.keyboard.press("ArrowUp");
    await expect(markedRows(shell)).toHaveCount(1);
    await swipe(shell, "yank", sheetKeys(shell));
    await expect(field(shell)).toHaveValue("yank");
    await expect(markedRows(shell)).toHaveCount(0);
  });

  test("Swipe keeps the marked name in view", async ({ shell }) => {
    await openCommandWithTheKeys(shell);
    await shell.keyboard.press("ArrowDown");
    await expect(markedRows(shell)).toBeInViewport({ ratio: 1 });
    for (const pressed of ["false", "true"]) {
      await swipeSwitch(shell).click();
      await expect(swipeSwitch(shell)).toHaveAttribute("aria-pressed", pressed);
      await expect(markedRows(shell)).toBeInViewport({ ratio: 1 });
    }
  });
});

async function leaveTheWindowAHeightOf(page: Page, height: number): Promise<void> {
  const devtools = await page.context().newCDPSession(page);
  await devtools.send("Emulation.setDeviceMetricsOverride", {
    width: phone.width,
    height,
    screenWidth: phone.width,
    screenHeight: phone.height,
    deviceScaleFactor: 2.625,
    mobile: true,
  });
  await expect.poll(() => page.evaluate(() => innerHeight)).toBe(height);
}

async function openCommandWithTheKeys(page: Page): Promise<void> {
  await commandRow(page).getByRole("button", { name: "Command" }).click();
  await expect(sheet(page)).toContainText("M-x");
  const isTouchScreen = test.info().project.use.hasTouch === true;
  await expect(swipeSwitch(page)).toHaveAttribute("aria-pressed", String(isTouchScreen));
  if (!isTouchScreen) await swipeSwitch(page).click();
  await expect(sheetKeys(page)).toBeVisible();
}

async function showTheKeys(page: Page): Promise<void> {
  await writeByTap(page);
  await composer(page).getByRole("button", { name: "Show the swipe keys" }).click();
  await expect(words(page).getByRole("button").first()).toBeVisible();
}

async function writeByTap(page: Page): Promise<void> {
  const keyboard = composer(page).getByRole("button", { name: "Keyboard" });
  if ((await keyboard.getAttribute("aria-pressed")) === "true") await keyboard.click();
  await expect(suggestions(page)).toBeVisible();
}

async function lineWhenWriting(page: Page): Promise<Locator> {
  await composer(page).getByRole("button", { name: "Keyboard" }).click();
  return composer(page).getByRole("combobox", { name: "Command line" });
}

async function swipe(page: Page, letters: string, board = keys(page)): Promise<void> {
  await swipeWithoutLifting(page, letters, board);
  await page.mouse.up();
}

async function swipeWithoutLifting(page: Page, letters: string, board = keys(page)): Promise<void> {
  const [first, ...others] = letters;
  await moveTo(page, first!, board);
  await page.mouse.down();
  for (const letter of others) await moveTo(page, letter, board);
}

async function tapKey(page: Page, text: string, board = keys(page)): Promise<void> {
  await moveTo(page, text, board);
  await page.mouse.down();
  await page.mouse.up();
}

async function tapTheHideKey(page: Page, board = keys(page)): Promise<void> {
  const { x, y, width, height } = (await keyOf(board, "hide").boundingBox())!;
  const centre = [x + width / 2, y + height / 2] as const;
  if (test.info().project.use.hasTouch) await page.touchscreen.tap(...centre);
  else await page.mouse.click(...centre);
}

async function moveTo(page: Page, text: string, board: Locator): Promise<void> {
  const { x, y, width, height } = (await keyOf(board, text).boundingBox())!;
  await page.mouse.move(x + width / 2, y + height / 2, { steps: 8 });
}

function suggestions(page: Page): Locator {
  return composer(page).getByRole("region", { name: "Suggestions" });
}

function words(page: Page): Locator {
  return suggestions(page).locator(".words");
}

function keys(page: Page): Locator {
  return suggestions(page).locator(".keys");
}

function key(page: Page, text: string): Locator {
  return keyOf(keys(page), text);
}

function keyOf(board: Locator, text: string): Locator {
  return board.locator(`[data-key="${text}"]`);
}

function sheet(page: Page): Locator {
  return page.getByTestId("minibuffer");
}

function field(page: Page): Locator {
  return page.getByTestId("minibuffer-input");
}

function sheetKeys(page: Page): Locator {
  return sheet(page).locator(".keys");
}

function sheetWords(page: Page): Locator {
  return sheet(page).locator(".words");
}

function swipeSwitch(page: Page): Locator {
  return sheet(page).getByRole("button", { name: "Swipe" });
}

function markedRows(page: Page): Locator {
  return sheet(page).getByRole("option", { selected: true });
}

function preview(page: Page): Locator {
  return composer(page).locator(".chip.to-be-added");
}

function chips(page: Page): Locator {
  return composer(page)
    .getByRole("group", { name: "Command line" })
    .getByRole("button", { name: /, / });
}
