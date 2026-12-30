import {
  expect,
  test,
  type Browser,
  type BrowserContextOptions,
  type Page,
} from "@playwright/test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import {
  addVirtualAuthenticator,
  composer,
  connectionStatus,
  enroll,
  runLine,
  startFreshSession,
  startShellFromTheStartScreen,
} from "../e2e/support";
import { writeFeatureDocument } from "./document";
import { playStillsOnly, playTapScenes, playTypeScene } from "./scenes";
import {
  cameraDirector,
  desktop,
  installTapMarksAndCaptions,
  outputDirectory,
  phone,
  stillsDirector,
} from "./stage";

test.describe.configure({ mode: "serial" });

const shots = () => join(outputDirectory(), "shots");

test("screencast on the phone", async ({ browser, baseURL }) => {
  test.skip(test.info().project.name !== "phone", "the screencast is the phone's");
  const signedIn = await signIn(browser, { ...phone, baseURL });
  const context = await browser.newContext({
    ...phone,
    baseURL,
    storageState: signedIn,
    recordVideo: { dir: join(test.info().outputDir, "video"), size: phone.viewport },
  });
  await context.addInitScript(installTapMarksAndCaptions);
  const page = await context.newPage();
  await page.goto("/");
  await expect(connectionStatus(page)).toHaveText("Connected");
  await startShellFromTheStartScreen(page);

  const director = cameraDirector(page);
  await playTapScenes(page, director);
  await playTypeScene(page, director);
  await director.scene("");
  await page.waitForTimeout(1000);

  await context.close();
  await page.video()!.saveAs(join(outputDirectory(), "web-shell-screencast.webm"));
});

test("screenshots on the phone", async ({ browser, baseURL }) => {
  test.skip(test.info().project.name !== "phone", "the tap screenshots are the phone's");
  forgetHistory();
  const signedIn = await signIn(browser, { ...phone, baseURL });
  const context = await browser.newContext({ ...phone, baseURL, storageState: signedIn });
  const page = await context.newPage();
  await page.goto("/");
  await expect(connectionStatus(page)).toHaveText("Connected");
  await startAlone(page);
  await forgetSavedCommands(page);

  const director = stillsDirector(page, shots());
  await playTapScenes(page, director);
  await playStillsOnly(page, director);
  await context.close();

  const signedOut = await browser.newPage({ ...phone, baseURL });
  await signedOut.goto("/");
  await expect(signedOut.getByRole("button", { name: /passkey/i })).toBeVisible();
  await stillsDirector(signedOut, shots()).hold("login");
  await signedOut.close();
});

test("screenshot of type mode on a desktop", async ({ browser, baseURL }) => {
  test.skip(test.info().project.name !== "desktop", "type mode is the desktop's");
  const signedIn = await signIn(browser, { ...desktop, baseURL });
  const context = await browser.newContext({ ...desktop, baseURL, storageState: signedIn });
  const page = await context.newPage();
  await page.goto("/");
  await expect(connectionStatus(page)).toHaveText("Connected");
  await startFreshSession(page);
  await runLine(page, "cd notes-app");
  await runLine(page, "git --no-pager log --oneline --graph --all");

  await playTypeScene(page, stillsDirector(page, shots()));
  await context.close();

  writeFeatureDocument(shots(), join(outputDirectory(), "web-shell-features.html"));
});

async function signIn(browser: Browser, options: BrowserContextOptions) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  await addVirtualAuthenticator(page);
  await enroll(page);
  const state = await context.storageState();
  await context.close();
  return state;
}

function forgetHistory(): void {
  rmSync(join(process.env.WEB_SHELL_E2E_HOME!, "history.jsonl"), { force: true });
}

async function startAlone(page: Page): Promise<void> {
  await startFreshSession(page);
  await page.getByRole("button", { name: "Menu" }).click();
  const menu = page.getByRole("dialog", { name: "Menu" });
  const others = menu
    .getByRole("listitem")
    .filter({ hasNot: page.locator("[aria-current=true]") })
    .getByRole("button", { name: /^Close session on / });
  while ((await others.count()) > 0) {
    const before = await others.count();
    await others.first().click();
    await expect(others).toHaveCount(before - 1);
  }
  await menu.getByRole("button", { name: "Close the menu" }).click();
  await expect(menu).toBeHidden();
}

async function forgetSavedCommands(page: Page): Promise<void> {
  await composer(page).getByRole("button", { name: "History" }).click();
  const palette = page.getByRole("dialog", { name: "History" });
  const forgetButtons = palette.getByRole("button", { name: / from saved$/ });
  while ((await forgetButtons.count()) > 0) {
    const before = await forgetButtons.count();
    await forgetButtons.first().click();
    await expect(forgetButtons).toHaveCount(before - 1);
  }
  await palette.getByRole("button", { name: "Close history" }).click();
  await expect(palette).toBeHidden();
}
