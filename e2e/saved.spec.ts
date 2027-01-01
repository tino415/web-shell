import { readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import {
  chooseFromTheMenu,
  composer,
  connectionStatus,
  expect,
  output,
  runLine,
  screenshot,
  status,
  tap,
  test,
} from "./support";

test.describe("saved commands", () => {
  test.skip(({ isMobile }) => !isMobile, "the empty line's groups are the phone's");

  test("a line saved from its block comes back from the empty line and the history", async ({
    shell,
  }) => {
    const line = "echo kept for later";
    const ran = await runLine(shell, line);
    await expect(status(ran).getByLabel("exit 0")).toBeVisible();
    await ran.getByRole("button", { name: "Block actions" }).click();
    await ran.getByRole("menuitem", { name: "Save command" }).click();
    await composer(shell).getByRole("button", { name: "Keyboard", pressed: true }).click();

    const saved = suggestions(shell).getByRole("region", { name: /^Saved/ });
    await expect(saved.getByRole("button", { name: line, exact: true })).toBeVisible();
    await expect.poll(savedLinesOnTheServer).toEqual([line]);
    expect(statSync(savedCommandsFile()).mode & 0o777).toBe(0o600);
    await screenshot(shell, "saved-empty-line");

    await saved.getByRole("button", { name: line, exact: true }).click();
    await expect(composer(shell).getByRole("button", { name: "Run" })).toBeEnabled();
    const again = await runByTap(shell, line);
    await expect(output(again)).toHaveText("kept for later");

    await composer(shell).getByRole("button", { name: "History" }).click();
    const palette = shell.getByRole("dialog", { name: "History" });
    const savedInPalette = palette.getByRole("region", { name: "Saved" });
    await expect(savedInPalette.getByRole("button", { name: line, exact: true })).toBeVisible();
    await screenshot(shell, "saved-history-palette");
    const roomy = shell.viewportSize()!;
    await shell.setViewportSize({ width: roomy.width, height: 170 });
    await expect(palette.getByRole("button", { name: "Close history" })).toBeInViewport({
      ratio: 1,
    });
    await shell.setViewportSize(roomy);
    await savedInPalette.getByRole("button", { name: `Remove ${line} from saved` }).click();
    await expect(savedInPalette).toBeHidden();
    await expect(palette.getByRole("button", { name: `Save ${line}` }).first()).toBeVisible();
    await palette.getByRole("button", { name: "Close history" }).click();

    await expect(suggestions(shell).getByRole("region", { name: /^Saved/ })).toBeHidden();
    await expect.poll(savedLinesOnTheServer).toEqual([]);
  });
});

test("the Files buffer comes back from a reload on its folder, with nothing marked", async ({
  shell,
}) => {
  const ran = await runLine(shell, 'cd "$(mktemp -d)" && mkdir kept && touch kept/a kept/b && pwd');
  await expect(status(ran).getByLabel("exit 0")).toBeVisible();
  const folder = ((await output(ran).textContent()) ?? "").trim();
  await chooseFromTheMenu(shell, "Manage files");
  const files = shell.getByRole("region", { name: "Files", exact: true });
  await tap(files.getByRole("button", { name: "kept, folder" }));
  await tap(files.getByRole("checkbox", { name: "Mark a" }));
  await tap(files.getByRole("checkbox", { name: "Mark b" }));
  await expect(files.getByText("2 marked")).toBeVisible();

  await shell.reload();
  await expect(connectionStatus(shell)).toHaveText("Connected");
  await expect(files.locator("[aria-current=true]")).toHaveText("kept");
  await expect(files.getByRole("checkbox")).toHaveCount(2);
  await expect(files.getByRole("checkbox", { checked: true })).toHaveCount(0);
  rmSync(folder, { recursive: true });
});

function savedLinesOnTheServer(): string[] {
  const commands = JSON.parse(readFileSync(savedCommandsFile(), "utf8")) as { line: string }[];
  return commands.map((command) => command.line);
}

function savedCommandsFile(): string {
  return join(process.env.WEB_SHELL_E2E_HOME ?? "", "saved-commands.json");
}

async function runByTap(page: Page, line: string): Promise<Locator> {
  await composer(page).getByRole("button", { name: "Run" }).click();
  const ran = page.getByRole("article", { name: line, exact: true }).last();
  await expect(status(ran).getByLabel("exit 0")).toBeVisible();
  return ran;
}

function suggestions(page: Page): Locator {
  return composer(page).getByRole("region", { name: "Suggestions" });
}
