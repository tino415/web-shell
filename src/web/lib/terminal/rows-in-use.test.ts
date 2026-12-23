import { Terminal } from "@xterm/xterm";
import { describe, expect, it } from "vitest";
import { rowsInUse } from "./rows-in-use";

async function written(data: string): Promise<Terminal> {
  const terminal = new Terminal({ cols: 20, rows: 6, allowProposedApi: true });
  await new Promise<void>((resolve) => terminal.write(data, resolve));
  return terminal;
}

describe("rowsInUse", () => {
  it("counts one row for a single line of output", async () => {
    const terminal = await written("hi\r\n");
    expect(rowsInUse(terminal.buffer.active, terminal.rows)).toBe(1);
  });

  it("counts up to the last row with text", async () => {
    const terminal = await written("a\r\n\r\nc\r\n");
    expect(rowsInUse(terminal.buffer.active, terminal.rows)).toBe(3);
  });

  it("uses every row once the output scrolled", async () => {
    const terminal = await written("1\r\n2\r\n3\r\n4\r\n5\r\n6\r\n7\r\n");
    expect(rowsInUse(terminal.buffer.active, terminal.rows)).toBe(6);
  });

  it("uses every row on the alternate screen", async () => {
    const terminal = await written("\x1b[?1049hx");
    expect(rowsInUse(terminal.buffer.active, terminal.rows)).toBe(6);
  });
});
