import { describe, expect, it } from "vitest";
import { offscreenRenderer } from "./output-renderer";

const size = { cols: 10, rows: 5 };

describe("offscreenRenderer", () => {
  const renderer = offscreenRenderer();

  it("keeps the text of each line and drops the empty lines at the end", async () => {
    const output = await renderer.render("hello\r\nworld\r\n\r\n", size);
    expect(output.text).toBe("hello\nworld");
    expect(output.lines).toHaveLength(2);
  });

  it("keeps palette colours as theme variables", async () => {
    const output = await renderer.render("\x1b[31mred\x1b[0m plain", size);
    expect(output.lines[0]).toEqual([
      { text: "red", style: "color:var(--ansi-1)" },
      { text: " plain", style: "" },
    ]);
  });

  it("brightens bold palette colours like the terminal does", async () => {
    const output = await renderer.render("\x1b[1;32mok", size);
    expect(output.lines[0]).toEqual([
      { text: "ok", style: "color:var(--ansi-10);font-weight:bold" },
    ]);
  });

  it("turns 256-colour and true-colour codes into hex", async () => {
    const output = await renderer.render("\x1b[38;5;196ma\x1b[48;2;1;2;3mb", size);
    expect(output.lines[0]).toEqual([
      { text: "a", style: "color:#ff0000" },
      { text: "b", style: "color:#ff0000;background:#010203" },
    ]);
  });

  it("swaps the colours of inverse text", async () => {
    const output = await renderer.render("\x1b[7mx", size);
    expect(output.lines[0]).toEqual([
      { text: "x", style: "color:var(--terminal-bg);background:var(--terminal-fg)" },
    ]);
  });

  it("joins the rows the terminal wrapped into one line", async () => {
    const output = await renderer.render("0123456789abcdef\r\nnext", size);
    expect(output.text).toBe("0123456789abcdef\nnext");
    expect(output.lines).toHaveLength(2);
  });

  it("shows what carriage returns and line erases leave on screen", async () => {
    const output = await renderer.render("50%\r100%\r\nab\x1b[2K\rdone", size);
    expect(output.text).toBe("100%\ndone");
  });

  it("keeps the main screen of a program that used the alternate screen", async () => {
    const output = await renderer.render("before\r\n\x1b[?1049hfull screen\x1b[?1049lafter", size);
    expect(output.text).toBe("before\nafter");
  });

  it("starts each render from an empty terminal", async () => {
    await renderer.render("\x1b[31mfirst", size);
    const output = await renderer.render("second", size);
    expect(output.lines[0]).toEqual([{ text: "second", style: "" }]);
  });
});
