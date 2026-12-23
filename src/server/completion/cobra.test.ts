import { describe, expect, test } from "vitest";
import { cobraCandidates, isCobraCompletionFunction, parseCobraAnswer } from "./cobra";

describe("parseCobraAnswer", () => {
  test("values with descriptions and the directive on the last line", () => {
    expect(parseCobraAnswer("run\tRun a command\nrm\tRemove one or more containers\n:4\n")).toEqual(
      {
        completions: [
          { value: "run", description: "Run a command" },
          { value: "rm", description: "Remove one or more containers" },
        ],
        directive: 4,
      },
    );
  });

  test("a value without a description and an empty answer", () => {
    expect(parseCobraAnswer("main\n:0")).toEqual({
      completions: [{ value: "main" }],
      directive: 0,
    });
    expect(parseCobraAnswer(":36\n")).toEqual({ completions: [], directive: 36 });
  });

  test("active help lines are left out", () => {
    expect(parseCobraAnswer("_activeHelp_ Choose a pod\npod-1\n:4\n")?.completions).toEqual([
      { value: "pod-1" },
    ]);
  });

  test.each(["", "run\nrm\n", "run\n:x\n", "Error: unknown command\n"])(
    "%j without a directive is no answer",
    (output) => {
      expect(parseCobraAnswer(output)).toBeNull();
    },
  );
});

describe("cobraCandidates", () => {
  const subcommands = new Set(["run", "rm"]);

  test("subcommands, flags and values with their descriptions", () => {
    const answer = parseCobraAnswer("run\tRun\n--all\tAll of them\nweb-1\n:4\n")!;
    expect(cobraCandidates(answer, "", subcommands)).toEqual({
      candidates: [
        {
          insertText: "run",
          label: "run",
          description: "Run",
          kind: "subcommand",
          source: "program",
          appendSpace: true,
        },
        {
          insertText: "--all",
          label: "--all",
          description: "All of them",
          kind: "flag",
          source: "program",
          appendSpace: true,
        },
        {
          insertText: "web-1",
          label: "web-1",
          kind: "value",
          source: "program",
          appendSpace: true,
        },
      ],
      files: null,
    });
  });

  test("the typed prefix filters the values and quoting is applied", () => {
    const answer = parseCobraAnswer("my pod\nother\n:4\n")!;
    expect(cobraCandidates(answer, "my", subcommands).candidates).toMatchObject([
      { insertText: "'my pod'", label: "my pod" },
    ]);
  });

  test("no space after any value, or after one ending in = or /", () => {
    const noSpace = parseCobraAnswer("a\n:6\n")!;
    expect(cobraCandidates(noSpace, "", subcommands).candidates[0]?.appendSpace).toBe(false);
    const ending = parseCobraAnswer("--name=\ndir/\n:4\n")!;
    expect(cobraCandidates(ending, "", subcommands).candidates.map((c) => c.appendSpace)).toEqual([
      false,
      false,
    ]);
  });

  test("a flag value after = keeps the flag in what is inserted", () => {
    const answer = parseCobraAnswer("json\tJSON\ntable\n:4\n")!;
    expect(cobraCandidates(answer, "--format=j", subcommands).candidates).toEqual([
      {
        insertText: "--format=json",
        label: "--format=json",
        description: "JSON",
        kind: "value",
        source: "program",
        appendSpace: true,
      },
    ]);
  });

  test("files when nothing came and files are allowed", () => {
    expect(cobraCandidates(parseCobraAnswer(":0\n")!, "src/ma", subcommands).files).toEqual({
      path: "src/ma",
      insertPrefix: "",
      filter: {},
    });
    expect(cobraCandidates(parseCobraAnswer(":4\n")!, "x", subcommands).files).toBeNull();
    expect(cobraCandidates(parseCobraAnswer("a\n:0\n")!, "a", subcommands).files).toBeNull();
  });

  test("the values of a file extension filter are extensions", () => {
    const answer = parseCobraAnswer("yaml\nyml\n:8\n")!;
    expect(cobraCandidates(answer, "--file=co", subcommands)).toEqual({
      candidates: [],
      files: { path: "co", insertPrefix: "--file=", filter: { extensions: ["yaml", "yml"] } },
    });
  });

  test("directories only, inside the one directory given", () => {
    expect(cobraCandidates(parseCobraAnswer(":16\n")!, "", subcommands).files?.filter).toEqual({
      directoriesOnly: true,
      within: undefined,
    });
    expect(
      cobraCandidates(parseCobraAnswer("themes\n:16\n")!, "", subcommands).files?.filter,
    ).toEqual({ directoriesOnly: true, within: "themes" });
  });
});

test("a cobra program is known by the name of its completion function", () => {
  expect(isCobraCompletionFunction("__start_podman", "podman")).toBe(true);
  expect(isCobraCompletionFunction("__start_podman", "/usr/bin/podman")).toBe(true);
  expect(isCobraCompletionFunction("__start_podman", "kubectl")).toBe(false);
  expect(isCobraCompletionFunction("_git", "git")).toBe(false);
  expect(isCobraCompletionFunction(null, "git")).toBe(false);
});
