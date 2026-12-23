import { devices, type Locator, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

export const phone = { ...devices["Pixel 7"], deviceScaleFactor: 2 };
export const desktop = { ...devices["Desktop Chrome"], deviceScaleFactor: 2 };

export function outputDirectory(): string {
  const directory = process.env.WEB_SHELL_PRESENTATION_OUTPUT;
  if (!directory) throw new Error("WEB_SHELL_PRESENTATION_OUTPUT is not set");
  mkdirSync(directory, { recursive: true });
  return directory;
}

export interface Director {
  scene(caption: string): Promise<void>;
  tap(target: Locator): Promise<void>;
  type(field: Locator, text: string): Promise<void>;
  press(page: Page, key: string): Promise<void>;
  hold(shot?: string): Promise<void>;
}

export function cameraDirector(page: Page): Director {
  const afterTapMs = 750;
  const onResultMs = 1600;
  return {
    async scene(caption) {
      await page.evaluate((text) => window.showCaption?.(text), caption);
      await page.waitForTimeout(1200);
    },
    async tap(target) {
      await target.click();
      await page.waitForTimeout(afterTapMs);
    },
    async type(field, text) {
      await field.click();
      await field.pressSequentially(text, { delay: 160 });
      await page.waitForTimeout(afterTapMs);
    },
    async press(target, key) {
      await target.keyboard.press(key);
      await page.waitForTimeout(afterTapMs);
    },
    async hold() {
      await page.waitForTimeout(onResultMs);
    },
  };
}

export function stillsDirector(page: Page, shots: string): Director {
  mkdirSync(shots, { recursive: true });
  return {
    async scene() {},
    async tap(target) {
      await target.click();
    },
    async type(field, text) {
      await field.fill(text);
    },
    async press(target, key) {
      await target.keyboard.press(key);
    },
    async hold(shot) {
      if (shot === undefined) return;
      await page.waitForTimeout(400);
      await page.screenshot({ path: join(shots, `${shot}.jpg`), type: "jpeg", quality: 78 });
    },
  };
}

declare global {
  interface Window {
    showCaption?: (text: string) => void;
  }
}

export function installTapMarksAndCaptions(): void {
  const style = document.createElement("style");
  style.textContent = `
    .presentation-tap {
      position: fixed; z-index: 2147483647; pointer-events: none;
      inline-size: 34px; block-size: 34px; margin: -17px 0 0 -17px; border-radius: 50%;
      background: rgb(255 196 0 / 0.55); border: 2px solid rgb(255 160 0 / 0.95);
      animation: presentation-tap 750ms ease-out forwards;
    }
    @keyframes presentation-tap {
      from { transform: scale(0.6); opacity: 1; }
      to { transform: scale(1.5); opacity: 0; }
    }
    .presentation-caption {
      position: fixed; z-index: 2147483646; pointer-events: none;
      inset-inline: 10px; inset-block-start: 58px; padding: 8px 12px; border-radius: 10px;
      background: rgb(20 24 32 / 0.86); color: #fff; text-align: center;
      font: 600 15px/1.35 system-ui, sans-serif; box-shadow: 0 2px 10px rgb(0 0 0 / 0.3);
    }
    .presentation-caption:empty { display: none; }
  `;
  const caption = document.createElement("div");
  caption.className = "presentation-caption";

  function mount() {
    document.head.append(style);
    document.body.append(caption);
  }
  if (document.body) mount();
  else document.addEventListener("DOMContentLoaded", mount);

  window.showCaption = (text) => {
    caption.textContent = text;
  };
  window.addEventListener(
    "pointerdown",
    (event) => {
      const mark = document.createElement("div");
      mark.className = "presentation-tap";
      mark.style.left = `${event.clientX}px`;
      mark.style.top = `${event.clientY}px`;
      document.body.append(mark);
      setTimeout(() => mark.remove(), 800);
    },
    true,
  );
}
