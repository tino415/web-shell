import type { Locator, Page } from "@playwright/test";
import {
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

async function swipe(page: Page, letters: string): Promise<void> {
  await swipeWithoutLifting(page, letters);
  await page.mouse.up();
}

async function swipeWithoutLifting(page: Page, letters: string): Promise<void> {
  const [first, ...others] = letters;
  await moveTo(page, first!);
  await page.mouse.down();
  for (const letter of others) await moveTo(page, letter);
}

async function tapKey(page: Page, text: string): Promise<void> {
  await moveTo(page, text);
  await page.mouse.down();
  await page.mouse.up();
}

async function tapTheHideKey(page: Page): Promise<void> {
  const { x, y, width, height } = (await key(page, "hide").boundingBox())!;
  const centre = [x + width / 2, y + height / 2] as const;
  if (test.info().project.use.hasTouch) await page.touchscreen.tap(...centre);
  else await page.mouse.click(...centre);
}

async function moveTo(page: Page, text: string): Promise<void> {
  const { x, y, width, height } = (await key(page, text).boundingBox())!;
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
  return keys(page).locator(`[data-key="${text}"]`);
}

function preview(page: Page): Locator {
  return composer(page).locator(".chip.to-be-added");
}

function chips(page: Page): Locator {
  return composer(page)
    .getByRole("group", { name: "Command line" })
    .getByRole("button", { name: /, / });
}
