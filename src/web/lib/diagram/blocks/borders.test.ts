import { compile } from "svelte/compiler";
import { afterEach, describe, expect, it } from "vitest";
import blockSource from "./Block.svelte?raw";

const SCOPE = "block-scope";

function injectBlockStyles(): void {
  const { css } = compile(blockSource, { filename: "Block.svelte", cssHash: () => SCOPE });
  const style = document.createElement("style");
  style.textContent = css?.code ?? "";
  document.head.append(style);
}

function twoBlocksIn(container: string): HTMLElement {
  const holder = document.createElement("div");
  holder.className = container;
  holder.innerHTML = `<div class="block ${SCOPE}"></div><div class="block ${SCOPE}"></div>`;
  document.body.append(holder);
  return holder.lastElementChild as HTMLElement;
}

function dropsItsTopBorder(block: HTMLElement): boolean {
  return [...document.styleSheets]
    .flatMap((sheet) => [...sheet.cssRules])
    .some(
      (rule) =>
        rule instanceof CSSStyleRule &&
        ["0", "0px"].includes(rule.style.getPropertyValue("border-top-width")) &&
        block.matches(rule.selectorText),
    );
}

describe("the border between two blocks", () => {
  afterEach(() => {
    document.head.innerHTML = "";
    document.body.innerHTML = "";
  });

  it("is shared in a stack, where the second block drops its top border", () => {
    injectBlockStyles();
    expect(dropsItsTopBorder(twoBlocksIn("stack"))).toBe(true);
  });

  it("stays on each loose block, which stand apart", () => {
    injectBlockStyles();
    expect(dropsItsTopBorder(twoBlocksIn("blocks"))).toBe(false);
  });
});
