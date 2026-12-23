import {
  addVirtualAuthenticator,
  connectionStatus,
  enroll,
  expect,
  screenshot,
  test,
} from "./support";

test("enrolling a passkey lands in the shell", async ({ page }) => {
  await addVirtualAuthenticator(page);
  await enroll(page);
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { level: 1 })).not.toHaveText("web-shell");
  await expect(page.getByRole("region", { name: "Command composer" })).toBeVisible();
});

test("logging out and in again", async ({ page }) => {
  await addVirtualAuthenticator(page);
  await enroll(page);

  await page.getByRole("button", { name: "Menu" }).click();
  const menu = page.getByRole("dialog", { name: "Menu" });
  await expect(menu.getByText(/^Build \S+/)).toBeVisible();
  await menu.getByRole("button", { name: "Log out" }).click();

  const logIn = page.getByRole("button", { name: "Log in with a passkey" });
  await expect(logIn).toBeVisible();
  await screenshot(page, "login");
  await logIn.click();
  await expect(connectionStatus(page)).toHaveText("Connected");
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
