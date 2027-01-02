import type { Page } from "@playwright/test";
import {
  addVirtualAuthenticator,
  closeCurrentSession,
  closeSettings,
  composer,
  connectionStatus,
  enroll,
  expect,
  openMenu,
  openSettings,
  screenshot,
  startShellFromTheStartScreen,
  test,
} from "./support";

test("enrolling a passkey lands on the start screen, and Start shell opens a shell", async ({
  page,
}) => {
  await addVirtualAuthenticator(page);
  await enroll(page);
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("web-shell");
  await expect(composer(page)).toBeHidden();

  await startShellFromTheStartScreen(page);
  await expect(page.getByRole("heading", { level: 1 })).not.toHaveText("web-shell");
  await closeCurrentSession(page);
});

test("logging out and in again", async ({ page }) => {
  await addVirtualAuthenticator(page);
  await enroll(page);

  await page.getByRole("button", { name: "Files" }).click();
  const files = page.getByRole("dialog", { name: "Files" });
  await expect(files.locator("[aria-current=true]")).toHaveText("~");
  await expect(files.getByRole("list", { name: "Entries" })).toBeVisible();
  await expect(files.getByRole("button", { name: "Add path" })).toHaveCount(0);
  await files.getByRole("button", { name: "Close files" }).click();
  await expect.poll(() => rememberedFolders(page)).not.toBeNull();

  const drawer = await openSettings(page);
  await expect(drawer.getByText(/^Build \S+/)).toBeVisible();
  await closeSettings(page);
  const menu = await openMenu(page);
  await menu.getByRole("button", { name: "Log out" }).click();

  const logIn = page.getByRole("button", { name: "Log in with a passkey" });
  await expect(logIn).toBeVisible();
  expect(await rememberedFolders(page)).toBeNull();
  await screenshot(page, "login");
  await logIn.click();
  await expect(connectionStatus(page)).toHaveText("Connected");
});

test("a login that ended while the page was closed leaves no folders", async ({ page }) => {
  await addVirtualAuthenticator(page);
  await enroll(page);
  await page.evaluate(() => localStorage.setItem("web-shell.folders", '{"local":["/srv"]}'));
  await page.context().clearCookies();
  await page.reload();
  await expect(page.getByRole("button", { name: "Log in with a passkey" })).toBeVisible();
  expect(await rememberedFolders(page)).toBeNull();
});

test("a wrong enroll code is refused", async ({ page }) => {
  await addVirtualAuthenticator(page);
  await page.goto("/enroll");
  await page.getByRole("textbox", { name: "Enroll code" }).fill("WRONG-CODE-1234");
  await page.getByRole("button", { name: "Create passkey" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "This code is wrong or has expired. Run web-shell enroll on the machine for a new one.",
  );
  await screenshot(page, "enroll-refused");
});

function rememberedFolders(page: Page): Promise<string | null> {
  return page.evaluate(() => localStorage.getItem("web-shell.folders"));
}
