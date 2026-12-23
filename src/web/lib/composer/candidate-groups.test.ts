import { describe, expect, test } from "vitest";
import type { Candidate, CandidateKind } from "../../../shared/completion";
import {
  commonPrefix,
  distinctCandidates,
  groupCandidates,
  inGroupOrder,
  narrowCandidates,
  type GroupingChoices,
} from "./candidate-groups";

const candidate = (insertText: string, kind: CandidateKind, label = insertText): Candidate => ({
  insertText,
  label,
  kind,
  source: "program",
  appendSpace: true,
});

const noChoices: GroupingChoices = { expanded: new Set(), showingAll: new Set(), typed: "" };

const summary = (choices: GroupingChoices, candidates: Candidate[]) =>
  groupCandidates(candidates, choices).map((group) => ({
    kind: group.kind,
    count: group.count,
    shown: group.shown.length,
    hidden: group.hiddenCount,
    collapsed: group.collapsed,
  }));

describe("groupCandidates", () => {
  test("orders groups subcommand, command, flag, directory, file, variable, host, value", () => {
    const mixed = [
      candidate("v", "value"),
      candidate("h", "host"),
      candidate("$X", "variable"),
      candidate("f", "file"),
      candidate("d/", "directory"),
      candidate("-x", "flag"),
      candidate("ls", "command"),
      candidate("sub", "subcommand"),
    ];
    expect(groupCandidates(mixed, noChoices).map((group) => group.kind)).toEqual([
      "subcommand",
      "command",
      "flag",
      "directory",
      "file",
      "variable",
      "host",
      "value",
    ]);
  });

  test("each group carries its title and its full count", () => {
    const groups = groupCandidates([candidate("a", "file"), candidate("b", "file")], noChoices);
    expect(groups).toEqual([
      expect.objectContaining({ kind: "file", title: "Files", count: 2, hiddenCount: 0 }),
    ]);
  });

  test("a long group shows its first dozen and counts the rest", () => {
    const files = Array.from({ length: 20 }, (_, index) => candidate(`f${index}`, "file"));
    expect(summary(noChoices, files)).toEqual([
      { kind: "file", count: 20, shown: 12, hidden: 8, collapsed: false },
    ]);
    expect(groupCandidates(files, noChoices)[0]!.shown.at(-1)!.insertText).toBe("f11");
  });

  test("more shows the whole group", () => {
    const files = Array.from({ length: 20 }, (_, index) => candidate(`f${index}`, "file"));
    const choices = { ...noChoices, showingAll: new Set<CandidateKind>(["file"]) };
    expect(summary(choices, files)).toEqual([
      { kind: "file", count: 20, shown: 20, hidden: 0, collapsed: false },
    ]);
  });

  test("flags start collapsed when another group exists", () => {
    const candidates = [candidate("-a", "flag"), candidate("src/", "directory")];
    expect(summary(noChoices, candidates)).toEqual([
      { kind: "flag", count: 1, shown: 0, hidden: 0, collapsed: true },
      { kind: "directory", count: 1, shown: 1, hidden: 0, collapsed: false },
    ]);
  });

  test("flags alone are open and cannot be folded", () => {
    const [flags] = groupCandidates([candidate("-a", "flag")], noChoices);
    expect([flags!.collapsed, flags!.collapsible]).toEqual([false, false]);
  });

  test("flags beside another group can be folded", () => {
    const groups = groupCandidates([candidate("-a", "flag"), candidate("f", "file")], noChoices);
    expect(groups.map((group) => group.collapsible)).toEqual([true, false]);
  });

  test("flags open when expanded or when the word being built starts with a dash", () => {
    const candidates = [candidate("-a", "flag"), candidate("src/", "directory")];
    const expanded = { ...noChoices, expanded: new Set<CandidateKind>(["flag"]) };
    expect(summary(expanded, candidates)[0]!.collapsed).toBe(false);
    expect(summary({ ...noChoices, typed: "-" }, candidates)[0]!.collapsed).toBe(false);
  });

  test("no candidates, no groups", () => {
    expect(groupCandidates([], noChoices)).toEqual([]);
  });
});

describe("inGroupOrder", () => {
  test("flattens by kind order and keeps the order within a kind", () => {
    const flat = inGroupOrder([
      candidate("b", "file"),
      candidate("-x", "flag"),
      candidate("a", "file"),
      candidate("co", "subcommand"),
    ]);
    expect(flat.map((each) => each.insertText)).toEqual(["co", "-x", "b", "a"]);
  });
});

describe("narrowCandidates", () => {
  const branches = [
    candidate("checkout", "subcommand"),
    candidate("cherry-pick", "subcommand"),
    candidate("branch", "subcommand"),
    candidate("Changelog.md", "file"),
  ];

  test("keeps everything for an empty word", () => {
    expect(narrowCandidates(branches, "")).toHaveLength(4);
  });

  test("keeps what starts with the word, ignoring case", () => {
    expect(narrowCandidates(branches, "ch").map((each) => each.insertText)).toEqual([
      "checkout",
      "cherry-pick",
      "Changelog.md",
    ]);
  });

  test("matches the label when the inserted text differs", () => {
    const quoted = candidate("'my file'", "file", "my file");
    expect(narrowCandidates([quoted], "my")).toEqual([quoted]);
  });
});

describe("distinctCandidates", () => {
  test("drops a second candidate of the same kind and text", () => {
    const twice = [
      candidate("main", "value"),
      candidate("main", "value"),
      candidate("main", "file"),
    ];
    expect(distinctCandidates(twice)).toHaveLength(2);
  });
});

describe("commonPrefix", () => {
  test.each([
    [["checkout", "cherry-pick"], "che"],
    [["status"], "status"],
    [["a", "b"], ""],
    [[], ""],
    [["src/", "src/lib/"], "src/"],
  ])("of %j is %j", (texts, expected) => {
    expect(commonPrefix(texts)).toBe(expected);
  });
});
