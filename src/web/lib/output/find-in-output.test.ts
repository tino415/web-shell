import { describe, expect, it } from "vitest";
import { findInOutput, searchable } from "./find-in-output";
import { plainOutput } from "./rendered-output";

const outputOf = (text: string) => searchable(plainOutput(text, 80));
const plain = (text: string) => ({ text, style: "", found: false });
const hit = (text: string) => ({ text, style: "", found: true });

describe("findInOutput", () => {
  it("finds the lines that hold the text, whatever its case", () => {
    const found = findInOutput(outputOf("alpha\nBeta\nAlphabet"), "ALPHA", 200);

    expect(found.total).toBe(2);
    expect(found.lines.map((line) => line.first)).toEqual([
      { line: 0, start: 0, end: 5 },
      { line: 2, start: 0, end: 5 },
    ]);
  });

  it("takes the text as it is typed, not as a pattern", () => {
    const output = outputOf("a.c\nabc\n(1+1)*2");

    expect(findInOutput(output, "a.c", 200).lines.map((line) => line.first.line)).toEqual([0]);
    expect(findInOutput(output, "(1+1)*", 200).lines.map((line) => line.first.line)).toEqual([2]);
  });

  it("finds a letter whose capital is written in another way than usual", () => {
    expect(findInOutput(outputOf("Straße"), "STRAẞE", 200).total).toBe(1);
  });

  it("finds nothing for no text", () => {
    expect(findInOutput(outputOf("alpha\nbeta"), "", 200)).toEqual({ lines: [], total: 0 });
  });

  it("cuts a line into pieces around every place the text is", () => {
    const [line] = findInOutput(outputOf("an error, then another Error"), "error", 200).lines;

    expect(line?.first).toEqual({ line: 0, start: 3, end: 8 });
    expect(line?.pieces).toEqual([
      plain("an "),
      hit("error"),
      plain(", then another "),
      hit("Error"),
    ]);
  });

  it("keeps the style of each run when the text spans two of them", () => {
    const coloured = searchable({
      lines: [
        [
          { text: "make: ", style: "" },
          { text: "err", style: "color:red" },
          { text: "or 2", style: "" },
        ],
      ],
      text: "make: error 2",
      cols: 80,
      linesDropped: false,
    });

    const [line] = findInOutput(coloured, "error", 200).lines;

    expect(line?.pieces).toEqual([
      plain("make: "),
      { text: "err", style: "color:red", found: true },
      hit("or"),
      plain(" 2"),
    ]);
  });

  it("draws places that touch as one piece", () => {
    const [line] = findInOutput(outputOf("aaaa b"), "aa", 200).lines;

    expect(line?.first).toEqual({ line: 0, start: 0, end: 2 });
    expect(line?.pieces).toEqual([hit("aaaa"), plain(" b")]);
  });

  it("draws no more lines than asked and still counts every one", () => {
    const rows = Array.from({ length: 500 }, (_, at) => `row ${at}`).join("\n");

    const found = findInOutput(outputOf(rows), "row", 200);

    expect(found.total).toBe(500);
    expect(found.lines).toHaveLength(200);
    expect(found.lines.at(-1)?.first.line).toBe(199);
  });

  it("shows a long line as an excerpt around the first place the text is", () => {
    const long = `${"a".repeat(500)}needle${"b".repeat(500)}`;

    const [line] = findInOutput(outputOf(long), "needle", 200).lines;

    expect(line?.first).toEqual({ line: 0, start: 500, end: 506 });
    expect(line?.pieces).toEqual([
      plain("…"),
      plain("a".repeat(30)),
      hit("needle"),
      plain("b".repeat(84)),
      plain("…"),
    ]);
  });

  it("shows the end of a long line in full when the text is there", () => {
    const long = `${"a".repeat(200)}needle`;

    const [line] = findInOutput(outputOf(long), "needle", 200).lines;

    expect(line?.pieces).toEqual([plain("…"), plain("a".repeat(114)), hit("needle")]);
  });

  it("cuts a long line between two characters, never inside one", () => {
    const before = findInOutput(
      outputOf(`${"😀".repeat(100)} needle${"b".repeat(200)}`),
      "needle",
      1,
    );
    const after = findInOutput(outputOf(`needle ${"😀".repeat(100)}`), "needle", 1);

    expect(before.lines[0]?.pieces).toEqual([
      plain("…"),
      plain(`${"😀".repeat(15)} `),
      hit("needle"),
      plain("b".repeat(83)),
      plain("…"),
    ]);
    expect(after.lines[0]?.pieces).toEqual([
      hit("needle"),
      plain(` ${"😀".repeat(57)}`),
      plain("…"),
    ]);
  });

  it("shows a short line whole", () => {
    const short = `${"a".repeat(60)}needle${"b".repeat(20)}`;

    const [line] = findInOutput(outputOf(short), "needle", 200).lines;

    expect(line?.pieces).toEqual([plain("a".repeat(60)), hit("needle"), plain("b".repeat(20))]);
  });

  it("shows the whole text when it is longer than an excerpt", () => {
    const query = "n".repeat(150);

    const [line] = findInOutput(
      outputOf(`${"a".repeat(50)}${query}${"b".repeat(50)}`),
      query,
      1,
    ).lines;

    expect(line?.pieces).toEqual([plain("…"), plain("a".repeat(30)), hit(query), plain("…")]);
  });
});
