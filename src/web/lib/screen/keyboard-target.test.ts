import { afterEach, describe, expect, it } from "vitest";
import { belongsToFocusedControl } from "./keyboard-target";

describe("Enter on a focused button", () => {
  afterEach(() => document.body.replaceChildren());

  it("presses a button outside the buffer", () => {
    expect(belongsToTheButton("<button></button>")).toBe(true);
  });

  it("goes to the keys of the buffer inside it", () => {
    expect(belongsToTheButton(inBuffer("<button></button>"))).toBe(false);
  });

  it("presses a button of a view that leaves Enter to its buttons", () => {
    expect(
      belongsToTheButton(inBuffer("<div data-buttons-take-enter><button></button></div>")),
    ).toBe(true);
  });

  it("goes to the keys of such a view from what is selected with a press", () => {
    expect(
      belongsToTheButton(
        inBuffer('<div data-buttons-take-enter><button aria-pressed="true"></button></div>'),
      ),
    ).toBe(false);
  });
});

describe("Enter in a field", () => {
  afterEach(() => document.body.replaceChildren());

  it.each(["minibuffer", "form"])("goes to the keys of the %s", (sheet) => {
    expect(belongsTo("input", `<div data-testid="${sheet}"><input></div>`)).toBe(false);
  });
});

function inBuffer(html: string): string {
  return `<div data-testid="buffer-host">${html}</div>`;
}

function belongsToTheButton(html: string): boolean {
  return belongsTo("button", html);
}

function belongsTo(selector: string, html: string): boolean {
  document.body.innerHTML = html;
  const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true });
  document.querySelector(selector)!.dispatchEvent(event);
  return belongsToFocusedControl(event);
}
