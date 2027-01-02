import { expect, test as base, type CDPSession, type Locator, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function issueEnrollCode(): string {
  const printed = execFileSync("node", ["dist/server/main.js", "enroll"], {
    env: {
      ...process.env,
      WEB_SHELL_HOME: process.env.WEB_SHELL_E2E_HOME,
      WEB_SHELL_ORIGIN: process.env.WEB_SHELL_E2E_ORIGIN,
    },
    encoding: "utf8",
  });
  const code = /^ {2}(\S+)$/m.exec(printed)?.[1];
  if (!code) throw new Error(`no enroll code in: ${printed}`);
  return code;
}

export function homeOfTheAccount(): string {
  const home = process.env.WEB_SHELL_E2E_ACCOUNT_HOME;
  if (!home) throw new Error("WEB_SHELL_E2E_ACCOUNT_HOME is not set");
  return home;
}

const closesASession = /^Close session on /;

export interface VirtualAuthenticator {
  devtools: CDPSession;
  authenticatorId: string;
}

export async function addVirtualAuthenticator(page: Page): Promise<VirtualAuthenticator> {
  const devtools = await page.context().newCDPSession(page);
  await devtools.send("WebAuthn.enable");
  const { authenticatorId } = await devtools.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  return { devtools, authenticatorId };
}

export async function enroll(page: Page): Promise<void> {
  await page.goto(`/enroll?code=${issueEnrollCode()}`);
  await page.getByRole("button", { name: "Create passkey" }).click();
  await expect(page.getByRole("button", { name: "Menu" })).toBeVisible();
  await expect(connectionStatus(page)).toHaveText("Connected");
}

export function connectionStatus(page: Page): Locator {
  return page.getByRole("banner").getByRole("status");
}

export async function startFreshSession(page: Page): Promise<void> {
  const drawer = await openSettings(page);
  await drawer
    .getByRole("button", { name: /^Start shell on / })
    .first()
    .click();
  await expect(drawer).toBeHidden();
  await expect(page.getByRole("article")).toHaveCount(0);
  await expect(composer(page)).toBeVisible();
}

export async function openSettings(page: Page): Promise<Locator> {
  const menu = await openMenu(page);
  await menu.getByRole("button", { name: "Show machines and settings" }).click();
  await expect(menu).toBeHidden();
  await expect(settings(page)).toBeVisible();
  return settings(page);
}

export async function closeSettings(page: Page): Promise<void> {
  await settings(page).getByRole("button", { name: "Close machines and settings" }).click();
  await expect(settings(page)).toBeHidden();
}

export function settings(page: Page): Locator {
  return page.getByRole("dialog", { name: "Machines and settings" });
}

export async function openMenu(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: "Menu" }).click();
  const menu = page.getByRole("dialog", { name: "Menu" });
  await expect(menu).toBeVisible();
  return menu;
}

export async function chooseFromTheMenu(page: Page, row: string): Promise<void> {
  const menu = await openMenu(page);
  await menu.getByRole("button", { name: row, exact: true }).click();
  await expect(menu).toBeHidden();
}

export function composer(page: Page): Locator {
  return page.getByRole("region", { name: "Command composer" });
}

export async function runLine(page: Page, line: string): Promise<Locator> {
  const commandLine = composer(page).getByRole("combobox", { name: "Command line" });
  if (!(await commandLine.isVisible())) {
    await composer(page).getByRole("button", { name: "Keyboard", pressed: false }).click();
  }
  await commandLine.fill(line);
  const before = await blocksRunning(page, line).count();
  await composer(page).getByRole("button", { name: "Run" }).click();
  const runAnyway = composer(page).getByRole("button", { name: "Run anyway" });
  if (await runAnyway.isVisible()) await runAnyway.click();
  await expect(blocksRunning(page, line)).toHaveCount(before + 1);
  return blocksRunning(page, line).last();
}

function blocksRunning(page: Page, line: string): Locator {
  return page.getByRole("article", { name: line, exact: true });
}

export function block(page: Page, line: string): Locator {
  return blocksRunning(page, line).last();
}

export function output(block: Locator): Locator {
  return block.getByRole("region", { name: "Output" });
}

export function status(block: Locator): Locator {
  return block.getByRole("status", { name: "Status" });
}

export interface Edges {
  top: number;
  bottom: number;
}

export async function edgesOf(shown: Locator): Promise<Edges> {
  const { y, height } = (await shown.boundingBox())!;
  return { top: y, bottom: y + height };
}

export function bar(page: Page): Locator {
  return page.getByRole("banner");
}

export function commandRow(page: Page): Locator {
  return page.getByRole("toolbar", { name: "Commands" });
}

export async function screenshot(page: Page, name: string): Promise<void> {
  const directory = process.env.WEB_SHELL_SCREENSHOTS;
  if (!directory) return;
  mkdirSync(directory, { recursive: true });
  await page.screenshot({ path: join(directory, `${test.info().project.name}-${name}.png`) });
}

export interface CompletionTiming {
  line: string;
  cursor: number;
  ms: number;
  candidates: number;
}

export function recordCompletionTimes(page: Page): CompletionTiming[] {
  const times: CompletionTiming[] = [];
  const asked = new Map<string, { line: string; cursor: number; at: number }>();
  page.on("websocket", (socket) => {
    socket.on("framesent", ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type !== "complete") return;
      asked.set(message.requestId, { line: message.line, cursor: message.cursor, at: Date.now() });
    });
    socket.on("framereceived", ({ payload }) => {
      const message = JSON.parse(String(payload));
      const request = message.type === "completion" ? asked.get(message.requestId) : undefined;
      if (request === undefined) return;
      const { line, cursor, at } = request;
      times.push({
        line,
        cursor,
        ms: Date.now() - at,
        candidates: message.result.candidates.length,
      });
    });
  });
  return times;
}

export const test = base.extend<{ shell: Page; completionTimes: CompletionTiming[] }>({
  completionTimes: async ({ page }, use) => {
    const times = recordCompletionTimes(page);
    await use(times);
    const directory = process.env.WEB_SHELL_SCREENSHOTS;
    if (!directory || times.length === 0) return;
    mkdirSync(directory, { recursive: true });
    const { project, title } = test.info();
    const name = `${project.name}-${title.replace(/\W+/g, "-")}-completions.json`;
    writeFileSync(join(directory, name), JSON.stringify(times, null, 1));
  },
  shell: async ({ page, completionTimes }, use) => {
    void completionTimes;
    await logInWithTheWalksPasskey(page);
    await startFreshSession(page);
    await use(page);
    await closeCurrentSession(page);
  },
});

type StoredPasskey = Awaited<ReturnType<typeof storedPasskeyOf>>;

let walksPasskey: StoredPasskey | undefined;

async function logInWithTheWalksPasskey(page: Page): Promise<void> {
  const authenticator = await addVirtualAuthenticator(page);
  if (walksPasskey === undefined) {
    await enroll(page);
  } else {
    await authenticator.devtools.send("WebAuthn.addCredential", {
      authenticatorId: authenticator.authenticatorId,
      credential: walksPasskey,
    });
    await page.goto("/");
    await page.getByRole("button", { name: "Log in with a passkey" }).click();
    await expect(connectionStatus(page)).toHaveText("Connected");
  }
  walksPasskey = await storedPasskeyOf(authenticator);
}

async function storedPasskeyOf({ devtools, authenticatorId }: VirtualAuthenticator) {
  const { credentials } = await devtools.send("WebAuthn.getCredentials", { authenticatorId });
  return credentials[0];
}

export async function closeCurrentSession(page: Page): Promise<void> {
  const leaveFullScreen = page.getByRole("button", { name: "Leave full screen" });
  if (await leaveFullScreen.isVisible()) await leaveFullScreen.click();
  const drawer = await openSettings(page);
  const sessions = drawer
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name: closesASession }) });
  await expect(sessions.or(drawer.getByText("No session is open.")).first()).toBeVisible();
  const onScreen = sessions.filter({ has: page.locator("[aria-current=true]") });
  const wanted = (await onScreen.count()) > 0 ? onScreen : sessions.last();
  if ((await wanted.count()) === 0) return;
  await closeFromTheDrawer(page, wanted.getByRole("button", { name: closesASession }));
}

export async function closeSessionsWith(page: Page, buttons: Locator): Promise<void> {
  for (let left = await buttons.count(); left > 0; left--) {
    await closeFromTheDrawer(page, buttons.last());
    await expect(buttons).toHaveCount(left - 1);
  }
}

async function closeFromTheDrawer(page: Page, button: Locator): Promise<void> {
  const sessions = settings(page).getByRole("button", { name: closesASession });
  const before = await sessions.count();
  const question = page.getByTestId("minibuffer");
  await button.click();
  await expect
    .poll(async () => (await question.isVisible()) || (await sessions.count()) === before - 1)
    .toBe(true);
  if (!(await question.isVisible())) return;
  await question.getByRole("option", { name: "Yes" }).click();
  await expect(question).toBeHidden();
  await openSettings(page);
}

export async function startShellFromTheStartScreen(page: Page): Promise<void> {
  await startScreen(page).getByRole("button", { name: "Start shell" }).click();
  const machine = page.getByRole("listbox", { name: "Candidates" }).getByRole("option").first();
  await expect(machine.or(composer(page))).toBeVisible();
  if (await machine.isVisible()) await machine.click();
  await expect(composer(page)).toBeVisible();
}

export async function closeEverySession(page: Page): Promise<void> {
  const drawer = await openSettings(page);
  const closeButtons = drawer.getByRole("button", { name: closesASession });
  await expect(closeButtons.or(drawer.getByText("No session is open.")).first()).toBeVisible();
  await closeSessionsWith(page, closeButtons);
  await closeSettings(page);
}

export function startScreen(page: Page): Locator {
  return page.getByTestId("start-screen");
}

export interface Point {
  x: number;
  y: number;
}

export class Finger {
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

export async function fingerOn(page: Page): Promise<Finger> {
  const { width, height } = page.viewportSize()!;
  return new Finger(await page.context().newCDPSession(page), width, height);
}

export async function swipe(page: Page, letters: string, board = keys(page)): Promise<void> {
  await swipeWithoutLifting(page, letters, board);
  await page.mouse.up();
}

export async function swipeWithoutLifting(
  page: Page,
  letters: string,
  board = keys(page),
): Promise<void> {
  const [first, ...others] = letters;
  await moveTo(page, first!, board);
  await page.mouse.down();
  for (const letter of others) await moveTo(page, letter, board);
}

export async function moveTo(page: Page, text: string, board: Locator): Promise<void> {
  const { x, y, width, height } = (await keyOf(board, text).boundingBox())!;
  await page.mouse.move(x + width / 2, y + height / 2, { steps: 8 });
}

export function suggestions(page: Page): Locator {
  return composer(page).getByRole("region", { name: "Suggestions" });
}

export function keys(page: Page): Locator {
  return suggestions(page).locator(".keys");
}

export function keyOf(board: Locator, text: string): Locator {
  return board.locator(`[data-key="${text}"]`);
}

export class PhoneKeyboard {
  #composing = "";

  constructor(readonly devtools: CDPSession) {}

  async compose(letter: string): Promise<void> {
    if (!(await this.#pageComposes())) this.#composing = "";
    this.#composing += letter;
    await this.devtools.send("Input.imeSetComposition", {
      text: this.#composing,
      selectionStart: this.#composing.length,
      selectionEnd: this.#composing.length,
    });
  }

  async finishWord(): Promise<void> {
    if (await this.#pageComposes()) {
      await this.devtools.send("Input.insertText", { text: this.#composing });
    }
    this.#composing = "";
  }

  async #pageComposes(): Promise<boolean> {
    const { result } = await this.devtools.send("Runtime.evaluate", {
      expression: "globalThis.composes === true",
    });
    return result.value;
  }
}

export async function phoneKeyboardOn(page: Page): Promise<PhoneKeyboard> {
  await page.evaluate(() => {
    const note = (composes: boolean) => () => Object.assign(globalThis, { composes });
    addEventListener("compositionstart", note(true), true);
    addEventListener("compositionend", note(false), true);
  });
  return new PhoneKeyboard(await page.context().newCDPSession(page));
}

export async function tap(at: Locator): Promise<void> {
  if (test.info().project.use.hasTouch) await at.tap();
  else await at.click();
}

export { expect };
