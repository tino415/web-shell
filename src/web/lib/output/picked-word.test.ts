import { describe, expect, test } from "vitest";
import { pickWordAt, type PickedWord } from "./picked-word";

describe("pickWordAt", () => {
  test.each<[string, number, PickedWord]>([
    ["modified:   src/web/main.ts", 14, { text: "src/web/main.ts", start: 12, end: 27, parts: [] }],
    ["ls -la", 2, { text: "ls", start: 0, end: 2, parts: [] }],
    ["abc", 3, { text: "abc", start: 0, end: 3, parts: [] }],
    [
      "at run (/srv/app/main.js:10:15)",
      10,
      {
        text: "/srv/app/main.js:10:15",
        start: 8,
        end: 30,
        parts: ["/srv/app/main.js", "10", "15"],
      },
    ],
    [
      "see https://example.com/a?b=1.",
      6,
      { text: "https://example.com/a?b=1", start: 4, end: 29, parts: [] },
    ],
    ["PATH=/usr/bin", 2, { text: "PATH=/usr/bin", start: 0, end: 13, parts: ["PATH", "/usr/bin"] }],
    [
      "src/app.ts:12:  const x = 1",
      3,
      { text: "src/app.ts:12", start: 0, end: 13, parts: ["src/app.ts", "12"] },
    ],
    ["aa:bb:cc:dd:ee:ff", 3, { text: "aa:bb:cc:dd:ee:ff", start: 0, end: 17, parts: [] }],
    ["12:34:56", 1, { text: "12:34:56", start: 0, end: 8, parts: ["12", "34", "56"] }],
    ["open 'src/x.ts' now", 7, { text: "src/x.ts", start: 6, end: 14, parts: [] }],
    ["cd ..", 3, { text: "..", start: 3, end: 5, parts: [] }],
    ["a -> b", 2, { text: "->", start: 2, end: 4, parts: [] }],
    ["call foo(bar) twice", 6, { text: "foo(bar)", start: 5, end: 13, parts: [] }],
    ['(use "git add <file>..." to update)', 16, { text: "file", start: 15, end: 19, parts: [] }],
    ["Cannot find name 'stopTheLine'.", 20, { text: "stopTheLine", start: 18, end: 29, parts: [] }],
    ["--port=8080", 3, { text: "--port=8080", start: 0, end: 11, parts: ["--port", "8080"] }],
  ])("in %j at %i", (line, offset, word) => {
    expect(pickWordAt(line, offset)).toEqual(word);
  });

  test.each([
    ["a  b", 2],
    ["", 0],
    ["x", 2],
  ])("finds no word in %j at %i", (line, offset) => {
    expect(pickWordAt(line, offset)).toBeUndefined();
  });

  test.each([
    ['{"a":"b"}', '"a":"b"', ["a", "b"]],
    ["[INFO][main]", "[INFO][main]", []],
    ["<none>:<none>", "<none>:<none>", ["none", "none"]],
    ["dir/..", "dir/..", []],
    ["dir/..,", "dir/..", []],
    ["pkg/...", "pkg/...", []],
    ["done...", "done", []],
    ["'my", "my", []],
    ["API_URL=https://example.com/x", undefined, ["API_URL", "https://example.com/x"]],
    ['href="https://example.com"', undefined, ["href", "https://example.com"]],
    ["[docs](https://example.com)", undefined, ["docs", "https://example.com"]],
    ["ssh://host/x", "ssh://host/x", []],
    ["a::b::c::d", "a::b::c::d", ["a", "b", "c", "d"]],
    ["a::b::c::d::e", "a::b::c::d::e", []],
  ])("trims %j to %j, with the parts %j", (token, text, parts) => {
    const word = pickWordAt(token, 1);
    expect(word?.text).toBe(text ?? token);
    expect(word?.parts).toEqual(parts);
  });

  test("a quoted name with blanks is picked a word at a time", () => {
    expect(pickWordAt("'my notes.txt'", 2)?.text).toBe("my");
    expect(pickWordAt("'my notes.txt'", 6)?.text).toBe("notes.txt");
  });

  test("trims a run of brackets before a run of dots without freezing the page", () => {
    const startedAt = performance.now();
    pickWordAt("(".repeat(100_000) + "x/" + ".".repeat(100_000), 0);
    expect(performance.now() - startedAt).toBeLessThan(2000);
  });

  test.each(["(", "[", '"', "."])(
    "trims a long run of %j without freezing the page",
    (character) => {
      const startedAt = performance.now();
      pickWordAt(character.repeat(200_001) + "x", 0);
      pickWordAt("x" + character.repeat(200_001), 0);
      expect(performance.now() - startedAt).toBeLessThan(2000);
    },
  );
});
