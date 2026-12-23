import { describe, expect, test } from "vitest";
import type { Candidate, CompletionResult } from "../../../shared/completion";
import { offerFor, type CompletionAnswer } from "./offer";

const subcommand = (insertText: string): Candidate => ({
  insertText,
  label: insertText,
  kind: "subcommand",
  source: "program",
  appendSpace: true,
});

const answerFor = (line: string, result: Partial<CompletionResult>): CompletionAnswer => ({
  query: { line, cursor: line.length },
  result: {
    replaceStart: line.length,
    replaceEnd: line.length,
    candidates: [],
    truncated: false,
    ...result,
  },
});

const gitAnswer = answerFor("git ", {
  candidates: [subcommand("checkout"), subcommand("cherry-pick"), subcommand("commit")],
});

const atEnd = (line: string) => ({ line, cursor: line.length });

describe("offerFor", () => {
  test("no answer, no offer", () => {
    expect(offerFor(null, atEnd("git "))).toBeNull();
  });

  test("an answer for the same line and cursor is offered whole", () => {
    expect(offerFor(gitAnswer, atEnd("git "))).toEqual({
      range: { replaceStart: 4, replaceEnd: 4 },
      typed: "",
      candidates: gitAnswer.result.candidates,
      exact: true,
    });
  });

  test("while the word grows, the older answer is narrowed to it", () => {
    const offer = offerFor(gitAnswer, atEnd("git ch"));
    expect(offer).toEqual({
      range: { replaceStart: 4, replaceEnd: 6 },
      typed: "ch",
      candidates: [subcommand("checkout"), subcommand("cherry-pick")],
      exact: false,
    });
  });

  test("an answer for another word is not offered", () => {
    expect(offerFor(gitAnswer, atEnd("git checkout "))).toBeNull();
    expect(offerFor(gitAnswer, atEnd("git"))).toBeNull();
    expect(offerFor(gitAnswer, atEnd("ls "))).toBeNull();
  });

  test("an answer for a longer word is not narrowed after a backspace", () => {
    const chAnswer = answerFor("git ch", {
      replaceStart: 4,
      candidates: [subcommand("checkout"), subcommand("cherry-pick")],
    });
    expect(offerFor(chAnswer, atEnd("git c"))).toBeNull();
  });

  test("an operator typed after the word ends the narrowing", () => {
    expect(offerFor(gitAnswer, atEnd("git ch|"))).toBeNull();
  });

  test("an answer for a cursor inside the line is offered only for that cursor", () => {
    const inside: CompletionAnswer = {
      query: { line: "git  main", cursor: 4 },
      result: {
        replaceStart: 4,
        replaceEnd: 4,
        candidates: [subcommand("checkout")],
        truncated: false,
      },
    };
    expect(offerFor(inside, { line: "git  main", cursor: 4 })?.candidates).toHaveLength(1);
    expect(offerFor(inside, { line: "git c main", cursor: 5 })).toBeNull();
  });

  test("duplicates are dropped", () => {
    const twice = answerFor("git ", { candidates: [subcommand("add"), subcommand("add")] });
    expect(offerFor(twice, atEnd("git "))?.candidates).toEqual([subcommand("add")]);
  });
});
