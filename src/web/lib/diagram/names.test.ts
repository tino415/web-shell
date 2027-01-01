import { describe, expect, it } from "vitest";
import { nameFromWords } from "./names";

describe("the name of a command from the words typed for it", () => {
  it.each([
    ["Free memory", "free-memory"],
    ["Git: pull!", "git-pull"],
    ["deploy", "deploy"],
    ["  Free   memory ", "free-memory"],
    ["Voľné miesto", "voľné-miesto"],
    ["Top 10", "top-10"],
    ["already-hyphened", "already-hyphened"],
  ])("makes %j the name %s", (words, name) => {
    expect(nameFromWords(words)).toBe(name);
  });

  it.each([
    ["---", "A name needs a letter or a digit"],
    ["", "A name needs a letter or a digit"],
    ["👍", "A name needs a letter or a digit"],
    ["123", "123 cannot be a name"],
    ["1e3", "1e3 cannot be a name"],
    ["T", "t cannot be a name"],
    ["nil", "nil cannot be a name"],
  ])("refuses %j", (words, refusal) => {
    expect(() => nameFromWords(words)).toThrow(refusal);
  });
});
