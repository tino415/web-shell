import type { Locator, Page } from "@playwright/test";
import {
  bar,
  commandRow,
  composer,
  edgesOf,
  expect,
  output,
  runLine,
  screenshot,
  startFreshSession,
  status,
  test,
} from "./support";

test("the bar is the last row of a phone and the first of a wide screen", async ({
  shell,
  isMobile,
}) => {
  const { width, height } = shell.viewportSize()!;
  await (isMobile ? expectTheBarLast(shell, height) : expectTheBarFirst(shell));
  await screenshot(shell, "layout-bar");
  if (isMobile) return;
  await shell.setViewportSize({ width: 719, height });
  await expectTheBarLast(shell, height);
  await shell.setViewportSize({ width: 720, height });
  await expectTheBarFirst(shell);
  await shell.setViewportSize({ width, height });
});

test.describe("the page fits the screen it is on", () => {
  test.skip(({ isMobile }) => !isMobile, "the phone's sizes");

  test("Run stays on screen with the keyboard up, in landscape and with large text", async ({
    shell,
  }) => {
    await runLine(shell, "seq 1 40");
    await composer(shell).getByRole("button", { name: "Keyboard", pressed: true }).click();
    await filterField(shell).fill("git");

    await shell.setViewportSize({ width: 360, height: 380 });
    await expectComposerOnScreen(shell);
    await screenshot(shell, "layout-keyboard-up");

    await shell.setViewportSize({ width: 800, height: 360 });
    await expectComposerOnScreen(shell);
    await screenshot(shell, "layout-landscape");

    await shell.setViewportSize({ width: 360, height: 640 });
    await doubleTheTextSize(shell);
    await expectComposerOnScreen(shell);
    await screenshot(shell, "layout-large-text");
    const history = composer(shell).getByRole("button", { name: "History" });
    expect(await runsOutOfItsBox(history), "History fits its button").toBe(false);
  });

  test("Run stays on screen with a typed line of many lines", async ({ shell }) => {
    await composer(shell).getByRole("button", { name: "Keyboard", pressed: false }).click();
    const commandLine = composer(shell).getByRole("combobox", { name: "Command line" });
    await commandLine.fill("true\n".repeat(8) + "ec");
    await expect(composer(shell).getByRole("listbox", { name: "Suggestions" })).toBeVisible();

    for (const size of [
      { width: 360, height: 380 },
      { width: 800, height: 220 },
    ]) {
      await shell.setViewportSize(size);
      await expect(composer(shell).getByRole("button", { name: "Run" })).toBeInViewport({
        ratio: 1,
      });
      await expect(commandLine).toBeInViewport({ ratio: 1 });
      await screenshot(shell, `layout-many-lines-${size.height}`);
    }
  });

  test("the list keeps the latest output in view when the screen changes", async ({ shell }) => {
    const long = await runLine(shell, "seq 1 60");
    const lastLine = output(long).getByText("60", { exact: true });
    await expect(lastLine).toBeInViewport();
    await doubleTheTextSize(shell);
    await expect(lastLine).toBeInViewport();
    await shell.setViewportSize({ width: 800, height: 360 });
    await expect(lastLine).toBeInViewport();
    await shell.setViewportSize({ width: 1280, height: 800 });
    await expect(lastLine).toBeInViewport();
    await expect(shell.getByRole("button", { name: "Jump to the latest" })).toBeHidden();
  });

  test("the suggestions fold away while the list is read", async ({ shell }) => {
    const phone = shell.viewportSize()!;
    await runLine(shell, "seq 1 40");
    await runLine(shell, "seq 101 140");
    await runLine(shell, "seq 201 240");
    await composer(shell).getByRole("button", { name: "Keyboard", pressed: true }).click();
    const suggestions = composer(shell).getByRole("region", { name: "Suggestions" });
    const writeACommand = composer(shell).getByRole("button", { name: "Write a command" });
    const jumpToTheLatest = shell.getByRole("button", { name: "Jump to the latest" });
    const list = shell.getByRole("main");
    const heightOfTheList = async () => (await list.boundingBox())!.height;
    const whileWriting = await heightOfTheList();

    await list.hover();
    await shell.mouse.wheel(0, -100);
    await expect(suggestions).toBeHidden();
    await expect(writeACommand).toBeVisible();
    await expect(jumpToTheLatest).toBeHidden();
    expect(await heightOfTheList()).toBeGreaterThanOrEqual(whileWriting + 300);

    await shell.mouse.wheel(0, -1200);
    await expect(jumpToTheLatest).toBeVisible();
    await screenshot(shell, "fold-reading");

    await shell.setViewportSize({ width: 800, height: 360 });
    expect(await heightOfTheList()).toBeGreaterThanOrEqual(200);
    await screenshot(shell, "fold-landscape");
    await shell.setViewportSize(phone);

    await writeACommand.click();
    await expect(suggestions).toBeVisible();
    await expect(jumpToTheLatest).toBeVisible();

    await composer(shell).getByRole("button", { name: "Hide the suggestions" }).click();
    await expect(writeACommand).toBeVisible();
    await startFreshSession(shell);
    await expect(suggestions).toBeVisible();
  });

  test("a session opened from the top of the last one follows its output", async ({ shell }) => {
    await runLine(shell, "seq 1 40");
    await runLine(shell, "seq 101 140");
    await runLine(shell, "seq 201 240");
    await shell.getByRole("main").hover();
    await shell.mouse.wheel(0, -20_000);
    const jumpToTheLatest = shell.getByRole("button", { name: "Jump to the latest" });
    await expect(jumpToTheLatest).toBeVisible();

    await startFreshSession(shell);
    await expect(jumpToTheLatest).toBeHidden();
    const long = await runLine(shell, "seq 1 60");
    await expect(output(long).getByText("60", { exact: true })).toBeInViewport();
  });

  test("the way back from a program opens the folded composer", async ({ shell }) => {
    await runLine(shell, "seq 1 40");
    await runLine(shell, "seq 101 140");
    await runLine(shell, "seq 201 240");
    const cat = await runLine(shell, "cat");
    await composer(shell).getByRole("button", { name: "Keyboard", pressed: true }).click();
    const suggestions = composer(shell).getByRole("region", { name: "Suggestions" });
    await output(cat).click();
    await expect(suggestions).toBeHidden();

    await shell.getByRole("main").hover();
    await shell.mouse.wheel(0, -600);
    await expect(shell.getByRole("button", { name: "Jump to the latest" })).toBeVisible();
    await shell.getByRole("button", { name: "Back to the command line" }).click();
    await expect(suggestions).toBeVisible();

    await cat.getByRole("button", { name: "Interrupt" }).click();
    await expect(status(cat)).not.toContainText("Running");
  });

  test("the last block's menu opens whole above the composer", async ({ shell }) => {
    await shell.setViewportSize({ width: 360, height: 640 });
    await runLine(shell, "seq 1 3");
    const last = await runLine(shell, "echo last");
    await expect(output(last)).toHaveText("last");
    await composer(shell).getByRole("button", { name: "Keyboard", pressed: true }).click();

    await last.getByRole("button", { name: "Block actions" }).click();
    const menu = shell.getByRole("menu", { name: "Actions for echo last" });
    for (const item of await menu.getByRole("menuitem").all()) {
      await expect(item).toBeInViewport({ ratio: 1 });
    }
    await screenshot(shell, "layout-block-menu");
    await menu.getByRole("menuitem", { name: "Remove" }).click();
    await expect(shell.getByRole("article", { name: "echo last" })).toHaveCount(0);
  });

  test("a candidate's description goes on to a second line instead of being cut", async ({
    shell,
  }) => {
    await shell.setViewportSize({ width: 360, height: 640 });
    await doubleTheTextSize(shell);
    await filterField(shell).fill("ls");
    await composer(shell)
      .getByRole("listitem")
      .getByRole("button", { name: "ls", exact: true })
      .click();
    await filterField(shell).fill("--esc");

    const row = composer(shell).getByRole("button", { name: "--escape" });
    await expect(row).toHaveAccessibleDescription(/\w+ \w+ \w+/);
    await expect(row).toBeInViewport({ ratio: 1 });
    expect(await partsCutShort(row)).toEqual([]);
    await screenshot(shell, "layout-candidate-description");
  });

  test("every key of the key bar is a whole tap wide on a 360 pixel screen", async ({ shell }) => {
    await shell.setViewportSize({ width: 360, height: 640 });
    const cat = await runLine(shell, "cat");
    await output(cat).click();
    const keys = shell.getByRole("toolbar", { name: "Keys" });
    await expect(keys).toBeVisible();
    await screenshot(shell, "layout-key-bar");

    for (const key of await keys.getByRole("button").all()) {
      const name = await key.getAttribute("aria-label");
      await key.scrollIntoViewIfNeeded();
      await expect(key, `${name} is on screen`).toBeInViewport({ ratio: 1 });
      const box = (await key.boundingBox())!;
      expect(box.width, `${name} is a tap wide`).toBeGreaterThanOrEqual(44);
      expect(box.height, `${name} is a tap high`).toBeGreaterThanOrEqual(44);
    }
    expect(await shell.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
    const back = keys.getByRole("button", { name: "Back to the command line" });
    expect(await heightOfItsText(back), "the way back fits on one line").toBeLessThan(24);
    await keys.getByRole("button", { name: "Ctrl-D" }).click();
    await expect(status(cat).getByLabel("exit 0")).toBeVisible();
  });
});

async function expectTheBarLast(page: Page, height: number): Promise<void> {
  const place = await edgesOf(bar(page));
  expect(place.bottom).toBe(height);
  expect((await edgesOf(commandRow(page))).bottom).toBeCloseTo(place.top, 0);
}

async function expectTheBarFirst(page: Page): Promise<void> {
  expect((await edgesOf(bar(page))).top).toBe(0);
}

async function heightOfItsText(element: Locator): Promise<number> {
  return element.evaluate((button) => {
    const range = document.createRange();
    range.selectNodeContents(button);
    const rects = [...range.getClientRects()].filter((rect) => rect.height > 0);
    return (
      Math.max(...rects.map((rect) => rect.bottom)) - Math.min(...rects.map((rect) => rect.top))
    );
  });
}

async function runsOutOfItsBox(element: Locator): Promise<boolean> {
  return element.evaluate((button) => button.scrollWidth > button.clientWidth);
}

async function partsCutShort(row: Locator): Promise<string[]> {
  return row.evaluate((element) =>
    [...element.children]
      .filter(
        (part) => part.scrollWidth > part.clientWidth || part.scrollHeight > part.clientHeight,
      )
      .map((part) => part.textContent ?? ""),
  );
}

async function expectComposerOnScreen(page: Page): Promise<void> {
  await expect(composer(page).getByRole("button", { name: "Run" })).toBeInViewport({ ratio: 1 });
  await expect(filterField(page)).toBeInViewport({ ratio: 1 });
  await expect(composer(page).getByRole("button", { name: "History" })).toBeInViewport({
    ratio: 1,
  });
}

async function doubleTheTextSize(page: Page): Promise<void> {
  await page.addStyleTag({ content: "html { font-size: 200%; }" });
}

function filterField(page: Page): Locator {
  return composer(page).getByRole("textbox", { name: "Filter or type a word" });
}
