import { describe, expect, test } from "vitest";
import type { Candidate, CandidateKind } from "../../../shared/completion";
import type { Offer } from "./offer";
import { startTab, TabCycle } from "./tab-cycle";

const candidate = (insertText: string, kind: CandidateKind = "subcommand"): Candidate => ({
  insertText,
  label: insertText,
  kind,
  source: "program",
  appendSpace: !insertText.endsWith("/"),
});

const offerOf = (start: number, end: number, candidates: Candidate[]): Offer => ({
  range: { replaceStart: start, replaceEnd: end },
  typed: "",
  candidates,
  exact: true,
});

const atEnd = (line: string) => ({ line, cursor: line.length });

describe("startTab", () => {
  test("nothing to complete does nothing", () => {
    expect(startTab(atEnd("git x"), offerOf(4, 5, []))).toEqual({ kind: "nothing" });
  });

  test("a single candidate is applied with its space", () => {
    expect(startTab(atEnd("git sta"), offerOf(4, 7, [candidate("status")]))).toEqual({
      kind: "edit",
      edit: atEnd("git status "),
    });
  });

  test("a directory goes in without a space", () => {
    expect(startTab(atEnd("cd sr"), offerOf(3, 5, [candidate("src/", "directory")]))).toEqual({
      kind: "edit",
      edit: atEnd("cd src/"),
    });
  });

  test("several candidates first complete their common prefix", () => {
    const offer = offerOf(4, 6, [candidate("checkout"), candidate("cherry-pick")]);
    expect(startTab(atEnd("git ch"), offer)).toEqual({ kind: "edit", edit: atEnd("git che") });
  });

  test("with the prefix typed, Tab starts cycling", () => {
    const offer = offerOf(4, 7, [candidate("checkout"), candidate("cherry-pick")]);
    const start = startTab(atEnd("git che"), offer);
    expect(start.kind).toBe("cycle");
  });

  test("the cycle follows the order the menu shows", () => {
    const offer = offerOf(3, 3, [candidate("-l", "flag"), candidate("src/", "directory")]);
    const start = startTab(atEnd("ls "), offer);
    if (start.kind !== "cycle") throw new Error("expected a cycle");
    expect(start.cycle.candidates.map((each) => each.insertText)).toEqual(["-l", "src/"]);
  });
});

describe("TabCycle", () => {
  const cycle = () =>
    new TabCycle("git che", { replaceStart: 4, replaceEnd: 7 }, [
      candidate("checkout"),
      candidate("cherry-pick"),
      candidate("chess"),
    ]);

  test("steps through the candidates and wraps around", () => {
    const tabs = cycle();
    expect([tabs.step(1), tabs.step(1), tabs.step(1), tabs.step(1)].map((e) => e.line)).toEqual([
      "git checkout",
      "git cherry-pick",
      "git chess",
      "git checkout",
    ]);
    expect(tabs.index).toBe(0);
  });

  test("steps backwards from the last one", () => {
    const tabs = cycle();
    expect(tabs.step(-1).line).toBe("git chess");
    expect(tabs.step(-1).line).toBe("git cherry-pick");
    expect(tabs.index).toBe(1);
  });

  test("leaves the cursor after the candidate, without a space", () => {
    expect(cycle().step(1)).toEqual(atEnd("git checkout"));
  });
});
