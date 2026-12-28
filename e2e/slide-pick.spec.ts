import type { CDPSession, Locator, Page } from "@playwright/test";
import { composer, expect, output, runLine, screenshot, status, test } from "./support";

test.describe("a slide in from the right edge picks the next word", () => {
  test.skip(({ isMobile }) => !isMobile, "the slide is the phone's");

  test("a lift on a word puts it in the line and runs nothing", async ({ shell }) => {
    await writeByTap(shell);
    await screenshot(shell, "slide-pick-edge");
    const finger = await fingerOn(shell);
    const blocks = await shell.getByRole("article").count();

    await finger.down(finger.atTheEdge());
    await finger.slideTo({ x: finger.width * 0.7, y: finger.height * 0.4 });
    await finger.slideTo({ x: finger.width * 0.7, y: finger.height * 0.5 });
    await expect(levelLine(shell)).toHaveText("‹ names");
    await screenshot(shell, "slide-pick-letters");
    expect(await listIsAboveTheSuggestions(shell)).toBe(true);
    const word = await wordInTheBanner(shell);
    expect(await banner(shell).locator(".after").textContent()).toBe("");
    await finger.lift();

    await expect(banner(shell)).toHaveCount(0);
    await expect(chips(shell).last()).toHaveAccessibleName(`${word}, command`);
    await expect(shell.getByRole("article")).toHaveCount(blocks);
  });

  test("a slide straight to the left keeps the word and goes name by name", async ({ shell }) => {
    await writeByTap(shell);
    const finger = await fingerOn(shell);
    await finger.down(finger.atTheEdge());
    await finger.slideTo({ x: finger.width * 0.75, y: finger.atTheEdge().y });
    const word = await wordInTheBanner(shell);

    await finger.slideTo({ x: finger.width * 0.5, y: finger.atTheEdge().y });
    expect(await wordInTheBanner(shell)).toBe(word);
    await expect(whatALiftDoes(shell)).toHaveText(
      "Lift to add · name by name, slide right for the letters",
    );
    await expect(levelLine(shell)).toHaveText("letters ›");
    await expect.poll(() => heightOfASmallRow(shell)).toBeGreaterThan(9);
    await screenshot(shell, "slide-pick-names");
    await finger.lift();
    await expect(chips(shell).last()).toHaveAccessibleName(`${word}, command`);
  });

  test("a slide back to the right edge cancels", async ({ shell }) => {
    await writeByTap(shell);
    const finger = await fingerOn(shell);
    await finger.down(finger.atTheEdge());
    await finger.slideTo({ x: finger.width * 0.7, y: finger.height * 0.4 });
    await finger.slideTo({ x: finger.width - 10, y: finger.height * 0.4 });
    await expect(whatALiftDoes(shell)).toHaveText("Lift to cancel: the line stays as it is");
    await screenshot(shell, "slide-pick-cancel");
    await finger.lift();
    await expect(banner(shell)).toHaveCount(0);
    await expect(chips(shell)).toHaveCount(0);
  });

  test("a touch the system takes away picks nothing", async ({ shell }) => {
    await writeByTap(shell);
    const finger = await fingerOn(shell);
    await finger.down(finger.atTheEdge());
    await finger.slideTo({ x: finger.width * 0.6, y: finger.height * 0.4 });
    await expect(banner(shell)).toBeVisible();
    await finger.takenAway();
    await expect(banner(shell)).toHaveCount(0);
    await expect(chips(shell)).toHaveCount(0);
  });

  test("a pick over the folded composer unfolds it", async ({ shell }) => {
    await writeByTap(shell);
    await composer(shell).getByRole("button", { name: "Hide the suggestions" }).click();
    await expect(composer(shell).getByRole("button", { name: "Write a command" })).toBeVisible();
    await screenshot(shell, "slide-pick-folded");
    const word = await pickWithASlide(shell);
    await expect(composer(shell).getByRole("region", { name: "Suggestions" })).toBeVisible();
    await expect(chips(shell).last()).toHaveAccessibleName(`${word}, command`);
  });

  test("a slide goes on after the element it began on has left the page", async ({ shell }) => {
    await writeByTap(shell);
    const finger = await fingerOn(shell);
    await shell.evaluate(() => {
      const passing = document.createElement("div");
      passing.id = "passing";
      passing.style.cssText = "position: fixed; inset: 0; z-index: 99";
      document.body.append(passing);
    });
    await finger.down(finger.atTheEdge());
    await finger.slideTo({ x: finger.width * 0.7, y: finger.height * 0.4 });
    await shell.evaluate(() => document.getElementById("passing")!.remove());
    const before = await wordInTheBanner(shell);
    await finger.slideTo({ x: finger.width * 0.7, y: finger.height * 0.6 });
    const word = await wordInTheBanner(shell);
    expect(word).not.toBe(before);
    await finger.lift();
    await expect(chips(shell).last()).toHaveAccessibleName(`${word}, command`);
  });

  test("a second finger before the list opened ends the slide", async ({ shell }) => {
    await writeByTap(shell);
    const finger = await fingerOn(shell);
    await finger.down(finger.atTheEdge());
    await finger.joinedBy({ x: finger.width * 0.3, y: finger.height * 0.6 });
    await finger.slideTo({ x: finger.width * 0.6, y: finger.height * 0.4 });
    await expect(banner(shell)).toHaveCount(0);
    await finger.lift();
    await expect(chips(shell)).toHaveCount(0);
  });

  test("the list closes when the folder it was made for is left", async ({ shell }) => {
    await runLine(shell, "sleep 3; cd /");
    await writeByTap(shell);
    const finger = await fingerOn(shell);
    await finger.down(finger.atTheEdge());
    await finger.slideTo({ x: finger.width * 0.6, y: finger.height * 0.4 });
    await expect(banner(shell)).toBeVisible();
    await expect(banner(shell)).toHaveCount(0);
    await finger.lift();
    await expect(chips(shell)).toHaveCount(0);
  });

  test("a slide over the output is no scroll of it: the composer stays open", async ({ shell }) => {
    const long = await runLine(shell, "seq 1 200");
    const latest = output(long).getByText("200", { exact: true });
    await expect(latest).toBeInViewport();
    const finger = await fingerOn(shell);
    await writeByTap(shell);
    await finger.down({ x: finger.width - 10, y: 100 });
    await finger.slideTo({ x: finger.width * 0.7, y: 100 });
    await finger.slideTo({ x: finger.width * 0.7, y: finger.height * 0.7 });
    await expect(banner(shell)).toBeVisible();
    await shell
      .locator("main > *")
      .first()
      .evaluate((list) => {
        list.scrollTop -= 40;
        return new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn)));
      });
    await expect(composer(shell).getByRole("region", { name: "Suggestions" })).toBeVisible();
    await expect(shell.getByRole("button", { name: "Jump to the latest" })).toBeHidden();
    await finger.takenAway();
  });

  test("a program that takes the screen before the list opens ends the slide", async ({
    shell,
  }) => {
    const pageErrors: Error[] = [];
    shell.on("pageerror", (error) => pageErrors.push(error));
    await chooseWhatFits(shell);
    await runLine(shell, "sleep 3; printf '\\033[?1049h'; sleep 2");
    await writeByTap(shell);
    const finger = await fingerOn(shell);
    const edge = finger.atTheEdge();
    const backToTheCommandLine = shell.getByRole("button", { name: "Back to the command line" });

    await finger.down(edge);
    await finger.slideTo({ x: edge.x - 8, y: edge.y });
    expect(await backToTheCommandLine.count()).toBe(0);
    await expect(backToTheCommandLine).toBeVisible();
    await finger.slideTo({ x: finger.width * 0.6, y: edge.y });
    await expect(banner(shell)).toHaveCount(0);
    await finger.lift();

    expect(pageErrors).toEqual([]);
    await expect(banner(shell)).toHaveCount(0);
  });

  test("a program that takes the screen ends a slide whose list is open", async ({ shell }) => {
    await runLine(shell, "sleep 4; printf '\\033[?1049h'; sleep 3");
    await writeByTap(shell);
    const finger = await fingerOn(shell);
    const backToTheCommandLine = shell.getByRole("button", { name: "Back to the command line" });

    await finger.down(finger.atTheEdge());
    await finger.slideTo({ x: finger.width * 0.7, y: finger.height * 0.4 });
    await expect(banner(shell)).toBeVisible();
    expect(await backToTheCommandLine.count()).toBe(0);
    await expect(backToTheCommandLine).toBeVisible();
    await expect(backToTheCommandLine).toHaveCount(0);
    await expect(composer(shell)).toBeVisible();

    await expect(banner(shell)).toHaveCount(0);
    await finger.lift();
    await expect(chips(shell)).toHaveCount(0);
  });

  test("on a low screen the first name is drawn below the banner", async ({ shell }) => {
    await writeByTap(shell);
    await shell.setViewportSize({ width: 412, height: 400 });
    const finger = await fingerOn(shell);
    await finger.down({ x: finger.width - 6, y: 50 });
    await finger.slideTo({ x: finger.width * 0.7, y: 50 });
    const bannerBox = (await banner(shell).boundingBox())!;
    const focusedRowBox = (await focusedRow(shell).boundingBox())!;
    expect(focusedRowBox.y).toBeGreaterThanOrEqual(bannerBox.y + bannerBox.height);
    await finger.takenAway();
  });

  test("near the top the name under the finger is drawn below the banner", async ({ shell }) => {
    await writeByTap(shell);
    const finger = await fingerOn(shell);
    await finger.down({ x: finger.width - 6, y: 79 });
    await finger.slideTo({ x: finger.width * 0.7, y: 79 });
    const bannerBox = (await banner(shell).boundingBox())!;
    const highestTopOfTheFocusedRow = await highestTopWhileSliding(shell, finger, 79, 125);
    expect(highestTopOfTheFocusedRow).toBeGreaterThanOrEqual(bannerBox.y + bannerBox.height);
    await finger.takenAway();
  });

  test("under a taller banner the name under the finger is still drawn below it", async ({
    shell,
  }) => {
    await writeByTap(shell);
    await shell.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
    const finger = await fingerOn(shell);
    await finger.down({ x: finger.width - 6, y: 90 });
    await finger.slideTo({ x: finger.width * 0.7, y: 90 });
    const highestTopOfTheFocusedRow = await highestTopWhileSliding(shell, finger, 79, 200);
    const bannerBox = (await banner(shell).boundingBox())!;
    expect(highestTopOfTheFocusedRow).toBeGreaterThanOrEqual(bannerBox.y + bannerBox.height);
    await finger.takenAway();
  });

  test("What fits lists one level and is kept over a reload", async ({ shell }) => {
    const whatFits = await chooseWhatFits(shell);

    await writeByTap(shell);
    const finger = await fingerOn(shell);
    await finger.down(finger.atTheEdge());
    await finger.slideTo({ x: finger.width * 0.7, y: finger.height * 0.4 });
    await expect(whatALiftDoes(shell)).toHaveText(
      /^Lift to add · \d+ of (over )?\d+, the rest through the filter$/,
    );
    await expect(levelLine(shell)).toHaveCount(0);
    await finger.slideTo({ x: finger.width - 6, y: finger.height * 0.4 });
    await finger.lift();

    await shell.reload();
    await shell.getByRole("button", { name: "Menu" }).click();
    await expect(whatFits).toHaveAttribute("aria-pressed", "true");
    await shell.getByRole("button", { name: "Close the menu" }).click();
  });

  test("a tap on the end of Run under the edge runs the line", async ({ shell }) => {
    await writeByTap(shell);
    await filterField(shell).fill("true");
    const run = composer(shell).getByRole("button", { name: "Run" });
    const box = (await run.boundingBox())!;
    const finger = await fingerOn(shell);
    const end = { x: box.x + box.width - 4, y: box.y + box.height / 2 };
    expect(end.x).toBeGreaterThan(finger.width - 24);
    await finger.down(end);
    await finger.lift();
    const ran = shell.getByRole("article", { name: "true", exact: true });
    await expect(status(ran).getByLabel("exit 0")).toBeVisible();
  });

  test("a drag up along the edge still scrolls the output", async ({ shell }) => {
    const long = await runLine(shell, "seq 1 200");
    await expect(output(long).getByText("200", { exact: true })).toBeInViewport();
    const list = shell.locator("main > *").first();
    const scrolled = () => list.evaluate((element) => element.scrollTop);
    await list.evaluate((element) => element.scrollTo(0, 100));
    const before = await scrolled();
    await writeByTap(shell);
    const finger = await fingerOn(shell);
    const box = (await list.boundingBox())!;
    await finger.down({ x: finger.width - 10, y: box.y + box.height - 20 });
    await finger.slideTo({ x: finger.width - 10, y: box.y + 20 });
    await expect(banner(shell)).toHaveCount(0);
    await finger.lift();
    await expect.poll(scrolled).toBeGreaterThan(before + 50);
  });

  test("a slide opens nothing while a running block has the keys", async ({ shell }) => {
    const cat = await runLine(shell, "cat");
    await composer(shell).getByRole("button", { name: "Keyboard", pressed: true }).click();
    await output(cat).click();
    await expect(shell.getByRole("button", { name: "Back to the command line" })).toBeVisible();
    const finger = await fingerOn(shell);
    await finger.down(finger.atTheEdge());
    await finger.slideTo({ x: finger.width * 0.6, y: finger.height * 0.4 });
    await expect(banner(shell)).toHaveCount(0);
    await finger.lift();
    await cat.getByRole("button", { name: "Interrupt" }).click();
    await expect(status(cat)).not.toContainText("Running");
  });
});

interface Point {
  x: number;
  y: number;
}

class Finger {
  #at: Point = { x: 0, y: 0 };
  #others: Point[] = [];

  constructor(
    readonly devtools: CDPSession,
    readonly width: number,
    readonly height: number,
  ) {}

  atTheEdge(): Point {
    return { x: this.width - 6, y: this.height * 0.3 };
  }

  async down(at: Point): Promise<void> {
    this.#at = at;
    await this.#send("touchStart", [at]);
  }

  async joinedBy(other: Point): Promise<void> {
    this.#others = [other];
    await this.#send("touchStart", [this.#at, other]);
  }

  async slideTo(to: Point): Promise<void> {
    const from = this.#at;
    const steps = Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 6);
    for (let step = 1; step <= steps; step++) {
      const share = step / steps;
      this.#at = { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share };
      await this.#send("touchMove", [this.#at, ...this.#others]);
    }
  }

  lift(): Promise<void> {
    return this.#send("touchEnd", []);
  }

  takenAway(): Promise<void> {
    return this.#send("touchCancel", []);
  }

  async #send(
    type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel",
    touchPoints: Point[],
  ): Promise<void> {
    await this.devtools.send("Input.dispatchTouchEvent", { type, touchPoints });
  }
}

async function fingerOn(page: Page): Promise<Finger> {
  const { width, height } = page.viewportSize()!;
  return new Finger(await page.context().newCDPSession(page), width, height);
}

async function writeByTap(page: Page): Promise<void> {
  const keyboard = composer(page).getByRole("button", { name: "Keyboard" });
  if ((await keyboard.getAttribute("aria-pressed")) === "true") await keyboard.click();
  await expect(
    composer(page).getByRole("region", { name: "Suggestions" }).getByRole("listitem").first(),
  ).toBeVisible();
}

async function chooseWhatFits(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: "Menu" }).click();
  const whatFits = page.getByRole("button", { name: "What fits" });
  await whatFits.scrollIntoViewIfNeeded();
  await screenshot(page, "slide-pick-setting");
  await whatFits.click();
  await expect(whatFits).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Close the menu" }).click();
  return whatFits;
}

async function pickWithASlide(page: Page): Promise<string> {
  const finger = await fingerOn(page);
  await finger.down(finger.atTheEdge());
  await finger.slideTo({ x: finger.width * 0.7, y: finger.height * 0.4 });
  const word = await wordInTheBanner(page);
  await finger.lift();
  return word;
}

async function highestTopWhileSliding(
  page: Page,
  finger: Finger,
  from: number,
  to: number,
): Promise<number> {
  let highest = Infinity;
  for (let y = from; y <= to; y += 0.5) {
    await finger.slideTo({ x: finger.width * 0.7, y });
    highest = Math.min(highest, (await focusedRow(page).boundingBox())!.y);
  }
  return highest;
}

function picker(page: Page): Locator {
  return composer(page).locator(".slide-picker");
}

function banner(page: Page): Locator {
  return picker(page).locator(".banner");
}

function focusedRow(page: Page): Locator {
  return picker(page).locator(".row.focus");
}

async function wordInTheBanner(page: Page): Promise<string> {
  return (await banner(page).locator(".will b").textContent())!;
}

function whatALiftDoes(page: Page): Locator {
  return banner(page).locator(".say");
}

function levelLine(page: Page): Locator {
  return picker(page).locator(".level-line");
}

function heightOfASmallRow(page: Page): Promise<number> {
  return picker(page)
    .locator(".row")
    .first()
    .evaluate((row) => row.getBoundingClientRect().height);
}

async function listIsAboveTheSuggestions(page: Page): Promise<boolean> {
  const heading = composer(page).getByRole("region", { name: "Suggestions" }).getByRole("heading");
  const { x, y, width, height } = (await heading.first().boundingBox())!;
  const middle = { x: x + width / 2, y: y + height / 2 };
  return picker(page)
    .locator(".list")
    .evaluate((list: HTMLElement, { x, y }) => {
      list.style.pointerEvents = "auto";
      const isOnTop = list.contains(document.elementFromPoint(x, y));
      list.style.pointerEvents = "";
      return isOnTop;
    }, middle);
}

function chips(page: Page): Locator {
  return composer(page)
    .getByRole("group", { name: "Command line" })
    .getByRole("button", { name: /, / });
}

function filterField(page: Page): Locator {
  return composer(page).getByRole("textbox", { name: "Filter or type a word" });
}
