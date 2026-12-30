import { test as base, type Locator, type Page } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import {
  closeEverySession,
  composer,
  connectionStatus,
  expect,
  output,
  runLine,
  startScreen,
  status,
  test,
} from "./support";

interface ManifestIcon {
  src: string;
  sizes: string;
  type: string;
  purpose?: string;
}

base("the manifest makes the shell installable", async ({ page }) => {
  await page.goto("/");
  const href = await page.locator('link[rel="manifest"]').getAttribute("href");
  const manifest = await (await page.request.get(href!)).json();

  expect(manifest).toMatchObject({
    name: "web-shell",
    short_name: "web-shell",
    display: "standalone",
    start_url: "/",
    scope: "/",
  });
  expect(manifest.theme_color).toMatch(/^#[0-9a-f]{6}$/);
  expect(manifest.background_color).toMatch(/^#[0-9a-f]{6}$/);
  const icons: ManifestIcon[] = manifest.icons;
  expect(icons.filter((icon) => icon.purpose === "maskable")).not.toHaveLength(0);
  for (const icon of icons) {
    const response = await page.request.get(icon.src);
    expect(response.ok(), icon.src).toBe(true);
    expect(response.headers()["content-type"]).toContain(icon.type);
    if (icon.type === "image/png") {
      const [width, height] = icon.sizes.split("x").map(Number);
      expect(pngSize(await response.body()), icon.src).toEqual({ width, height });
    }
  }
  for (const size of ["192x192", "512x512"]) {
    expect(icons.map((icon) => icon.sizes)).toContain(size);
  }
});

test("offline, the shell opens from its service worker and offers a retry", async ({ shell }) => {
  await controlledByServiceWorker(shell);

  await shell.context().setOffline(true);
  await shell.reload();
  await expect(shell.getByRole("button", { name: "Menu" })).toBeVisible();
  const unreachable = shell.getByRole("status").filter({ hasText: "Cannot reach the server." });
  await expect(unreachable).toBeVisible();
  expect(await fetchOutcome(shell, "/api/health")).toBe("failed");

  await shell.context().setOffline(false);
  await unreachable.getByRole("button", { name: "Retry" }).click();
  await expect(connectionStatus(shell)).toHaveText("Connected");
  await expect(unreachable).toBeHidden();
  expect(await fetchOutcome(shell, "/api/health")).toBe("answered");
});

test("offline, the start screen opens scratch", async ({ shell }) => {
  await controlledByServiceWorker(shell);
  await closeEverySession(shell);
  await shell.context().setOffline(true);
  await shell.reload();
  await startScreen(shell).getByRole("button", { name: "Scratch" }).click();
  await expect(shell.getByRole("heading", { level: 1 })).toHaveText("*scratch*");

  await shell.context().setOffline(false);
  await shell.getByRole("button", { name: "Retry" }).click();
  await expect(connectionStatus(shell)).toHaveText("Connected");
  await expect(shell.getByRole("heading", { level: 1 })).toHaveText("*scratch*");
});

test("a new version waits for Reload instead of reloading on its own", async ({ shell }) => {
  await controlledByServiceWorker(shell);
  const sleeping = await runLine(shell, "echo started; sleep 30");
  await expect(output(sleeping)).toContainText("started");
  await shell.evaluate(() => Object.assign(window, { samePage: true }));

  nextBuildOfTheWorker();
  await shell.evaluate(async () => {
    await (await navigator.serviceWorker.getRegistration())!.update();
  });

  const ready = shell.getByRole("status").filter({ hasText: "A new version is ready." });
  await expect(ready).toBeVisible();
  await expect(status(sleeping)).toContainText("Running");
  expect(await shell.evaluate(() => "samePage" in window)).toBe(true);

  const reloaded = shell.waitForEvent("load");
  await ready.getByRole("button", { name: "Reload" }).click();
  await reloaded;
  expect(await shell.evaluate(() => "samePage" in window)).toBe(false);
  await expect(connectionStatus(shell)).toHaveText("Connected");
  await expect(ready).toBeHidden();
  const replayed = shell.getByRole("article", { name: "echo started; sleep 30" });
  await expect(status(replayed)).toContainText("Running");
  await replayed.getByRole("button", { name: "Interrupt" }).click();
});

test("The toast leaves the command line and the swipe keys uncovered", async ({
  shell,
  isMobile,
}) => {
  await controlledByServiceWorker(shell);
  nextBuildOfTheWorker();
  await lookForANewVersion(shell);
  await expect(toast(shell)).toBeVisible();

  const covered = await boxOf(toast(shell));
  expect(overlap(covered, await boxOf(composer(shell)))).toBe(false);
  if (!isMobile) return;
  const keyboard = composer(shell).getByRole("button", { name: "Keyboard" });
  if ((await keyboard.getAttribute("aria-pressed")) === "true") await keyboard.click();
  await composer(shell).getByRole("button", { name: "Show the swipe keys" }).click();
  const keys = composer(shell).getByRole("region", { name: "Suggestions" }).locator(".keys");
  await expect(keys).toBeVisible();
  expect(overlap(await boxOf(toast(shell)), await boxOf(keys))).toBe(false);
});

test("After ✕ the menu reloads to the new version", async ({ shell }) => {
  await controlledByServiceWorker(shell);
  await shell.evaluate(() => Object.assign(window, { samePage: true }));
  nextBuildOfTheWorker();
  await lookForANewVersion(shell);

  await toast(shell).getByRole("button", { name: "Put away" }).click();
  await expect(toast(shell)).toBeHidden();
  const menuButton = shell.getByRole("button", { name: "Menu", exact: true });
  await expect(menuButton).toHaveAccessibleDescription("A new version is ready.");
  await menuButton.click();
  const reloaded = shell.waitForEvent("load");
  await shell
    .getByRole("dialog", { name: "Menu" })
    .getByRole("button", { name: "Reload to the new version" })
    .click();
  await reloaded;
  expect(await shell.evaluate(() => "samePage" in window)).toBe(false);
  await expect(connectionStatus(shell)).toHaveText("Connected");
  await expect(menuButton).not.toHaveAccessibleDescription("A new version is ready.");
});

const builtWorker = "dist/web/sw.js";
let workerAsBuilt: string | undefined;

function nextBuildOfTheWorker(): void {
  workerAsBuilt = readFileSync(builtWorker, "utf8");
  writeFileSync(builtWorker, `${workerAsBuilt}\n// the next build\n`);
}

test.afterEach(() => {
  if (workerAsBuilt !== undefined) writeFileSync(builtWorker, workerAsBuilt);
  workerAsBuilt = undefined;
});

async function lookForANewVersion(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await (await navigator.serviceWorker.getRegistration())!.update();
  });
}

function toast(page: Page): Locator {
  return page.getByRole("status").filter({ hasText: "A new version is ready." });
}

type Box = NonNullable<Awaited<ReturnType<Locator["boundingBox"]>>>;

async function boxOf(shown: Locator): Promise<Box> {
  const box = await shown.boundingBox();
  if (!box) throw new Error("nothing is shown");
  return box;
}

function overlap(one: Box, other: Box): boolean {
  return (
    one.x < other.x + other.width &&
    other.x < one.x + one.width &&
    one.y < other.y + other.height &&
    other.y < one.y + one.height
  );
}

async function controlledByServiceWorker(page: Page): Promise<void> {
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect(connectionStatus(page)).toHaveText("Connected");
  expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
}

function fetchOutcome(page: Page, path: string): Promise<string> {
  return page.evaluate(
    (url) =>
      fetch(url, { cache: "no-store" }).then(
        () => "answered",
        () => "failed",
      ),
    path,
  );
}

function pngSize(png: Buffer): { width: number; height: number } {
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}
