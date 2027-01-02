import type { Locator, Page } from "@playwright/test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  echo,
  keyRow,
  question,
  reload,
  removeTheInitFile,
  textOf,
  writeInitFile,
} from "./init-file-steps";
import { expect, screenshot, tap, test } from "./support";

const phoneWithItsKeyboardUp = { width: 412, height: 480 };

test.beforeEach(removeTheInitFile);
test.afterEach(removeTheInitFile);

const resizePictures = String.raw`(defcommand resize-pictures
    ((folder string "Folder: ")
     (width number "Width: ")
     (format choice "Format: " "jpeg" "webp" "png")
     (keep boolean "Keep the originals? "))
  (message "%s, %d, %s, %s" folder width format (if keep "kept" "gone")))
(add-to-list 'touch-row 'resize-pictures)
`;

const planATrip = String.raw`(defcommand plan-a-trip
    ((from string "From: ")
     (to string "To: ")
     (days number "Days: ")
     &optional
     (stop string "Stop: ")
     (hotel string "Hotel: ")
     (budget number "Budget: ")
     (note string "Note: "))
  (message "%s to %s, %d days, %s" from to days note))
(add-to-list 'touch-row 'plan-a-trip)
`;

test("A command with four questions asks them on one form", async ({ shell }) => {
  await haveCommand(shell, resizePictures);
  await tap(ownCommand(shell, "resize-pictures"));
  await expect(form(shell)).toBeVisible();
  await expect(question(shell)).toHaveCount(0);
  await expect(field(shell, "Folder")).toBeFocused();

  await field(shell, "Folder").fill("trip");
  await tap(field(shell, "Width"));
  await field(shell, "Width").fill("12a");
  await tap(button(shell, "webp"));
  await tap(button(shell, "Yes"));
  await tap(button(shell, "Run"));
  await expect(form(shell)).toContainText("Not a number: 12a");
  await screenshotOfTheForm(shell, "form-four-questions");

  await field(shell, "Width").fill("1200");
  await tap(button(shell, "Run"));
  await expect(form(shell)).toHaveCount(0);
  await expect(echo(shell)).toHaveText("trip, 1200, webp, kept");
});

test("Replace asks for both texts on one form", async ({ shell }) => {
  const file = join(mkdtempSync(join(tmpdir(), "web-shell-form-")), "fruit.txt");
  writeFileSync(file, "apple pie, apple juice\n");
  await shell.keyboard.press("Control+x");
  await shell.keyboard.press("Control+f");
  await shell.getByTestId("minibuffer-input").fill(file);
  await shell.keyboard.press("Enter");
  await expect(textOf(shell)).toHaveText("apple pie, apple juice");

  await tap(keyRow(shell).locator('[data-command="run-command"]'));
  await shell.getByTestId("minibuffer-input").fill("replace");
  await shell
    .getByRole("option")
    .filter({ hasText: /^Replace/ })
    .first()
    .click();
  await expect(field(shell, "Replace")).toBeFocused();
  await shell.keyboard.type("apple");
  await shell.keyboard.press("Enter");
  await expect(field(shell, "With")).toBeFocused();
  await shell.keyboard.type("pear");
  await screenshot(shell, "form-replace");
  await shell.keyboard.press("Enter");

  await expect(form(shell)).toHaveCount(0);
  await expect(textOf(shell)).toHaveText("pear pie, pear juice");
});

test("Seven questions fold the optional ones and stay inside the window", async ({ shell }) => {
  await shell.setViewportSize(phoneWithItsKeyboardUp);
  await haveCommand(shell, planATrip);
  await tap(ownCommand(shell, "plan-a-trip"));
  await expect(form(shell).getByRole("textbox")).toHaveCount(3);
  await screenshot(shell, "form-folded");

  await tap(form(shell).getByText("4 more, optional"));
  await expect(form(shell).getByRole("textbox")).toHaveCount(7);
  await field(shell, "Note").fill("by train");
  await expect(field(shell, "Note")).toBeInViewport({ ratio: 1 });
  await expect(button(shell, "Cancel")).toBeInViewport({ ratio: 1 });
  await expect(button(shell, "Run")).toBeInViewport({ ratio: 1 });
  await screenshot(shell, "form-unfolded");

  await shell.setViewportSize({ width: 412, height: 260 });
  await expect(button(shell, "Cancel")).toBeInViewport({ ratio: 1 });
  await expect(button(shell, "Run")).toBeInViewport({ ratio: 1 });
  await shell.setViewportSize(phoneWithItsKeyboardUp);

  await field(shell, "From").fill("Brno");
  await field(shell, "To").fill("Vienna");
  await field(shell, "Days").fill("3");
  await tap(button(shell, "Run"));
  await expect(echo(shell)).toHaveText("Brno to Vienna, 3 days, by train");
});

test("The form is filled and run with a keyboard alone", async ({ shell }) => {
  await haveCommand(shell, resizePictures);
  await ownCommand(shell, "resize-pictures").click();
  await expect(field(shell, "Folder")).toBeFocused();
  for (const text of ["trip", "1200", "w", "y"]) {
    await shell.keyboard.type(text);
    await shell.keyboard.press("Enter");
  }
  await expect(echo(shell)).toHaveText("trip, 1200, webp, kept");
});

test("Cancel closes the form and runs nothing", async ({ shell }) => {
  await haveCommand(shell, resizePictures);
  await tap(ownCommand(shell, "resize-pictures"));
  await tap(button(shell, "Cancel"));
  await expect(form(shell)).toHaveCount(0);
  await expect(echo(shell)).toHaveText("Quit");
});

async function haveCommand(page: Page, command: string): Promise<void> {
  writeInitFile(command);
  await reload(page);
}

async function screenshotOfTheForm(page: Page, name: string): Promise<void> {
  const before = page.viewportSize()!;
  await page.setViewportSize(
    before.width > phoneWithItsKeyboardUp.width ? before : phoneWithItsKeyboardUp,
  );
  await screenshot(page, name);
  await page.setViewportSize(before);
}

function ownCommand(page: Page, name: string): Locator {
  return keyRow(page).locator(`[data-command="${name}"]`);
}

function form(page: Page): Locator {
  return page.getByTestId("form");
}

function field(page: Page, label: string): Locator {
  return form(page).getByLabel(new RegExp(`^${label}`));
}

function button(page: Page, name: string): Locator {
  return form(page).getByRole("button", { name, exact: true });
}
