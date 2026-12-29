import { afterEach, describe, expect, it } from "vitest";
import { pressOnThePage } from "./key-on-the-page";

afterEach(() => document.body.replaceChildren());

describe("pressOnThePage", () => {
  it.each([
    ["C-r", { key: "r", ctrlKey: true, altKey: false }],
    ["M-f", { key: "f", ctrlKey: false, altKey: true }],
    ["C-M-a", { key: "a", ctrlKey: true, altKey: true }],
    ["C--", { key: "-", ctrlKey: true, altKey: false }],
  ])("presses %s in the focused field", (stroke, pressed) => {
    const field = document.body.appendChild(document.createElement("input"));
    field.focus();
    let seen: KeyboardEvent | undefined;
    field.addEventListener("keydown", (event) => (seen = event));
    expect(pressOnThePage(stroke)).toBe(false);
    expect(seen).toMatchObject(pressed);
  });

  it("tells when the page took the key", () => {
    document.body.addEventListener("keydown", (event) => event.preventDefault(), { once: true });
    expect(pressOnThePage("C-r")).toBe(true);
  });
});
