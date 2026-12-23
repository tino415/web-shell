import { describe, expect, test } from "vitest";
import { parseHelp } from "./helpText";

function flagsOf(text: string): [string, string, string | undefined][] {
  return parseHelp(text).flags.map(({ name, value, description }) => [name, value, description]);
}

describe("GNU help", () => {
  const ls = `Usage: ls [OPTION]... [FILE]...
List information about the FILEs (the current directory by default).

Mandatory arguments to long options are mandatory for short options too.
  -a, --all                  do not ignore entries starting with .
      --block-size=SIZE      with -l, scale sizes by SIZE when printing them;
                             e.g., '--block-size=M'; see SIZE format below

  -c                         with -lt: sort by, and show, ctime (time of last
                             change of file status information)
      --color[=WHEN]         color the output WHEN; more info below
  -A, --catenate, --concatenate   append tar files to an archive
  -N, --newer=DATE-OR-FILE, --after-date=DATE-OR-FILE
                             only store files newer than DATE-OR-FILE

Exit status:
 0  if OK,
 2  if serious trouble.
`;

  test("names, how they take a value, and the wrapped text joined", () => {
    expect(flagsOf(ls)).toEqual([
      ["-a", "none", "do not ignore entries starting with ."],
      ["--all", "none", "do not ignore entries starting with ."],
      [
        "--block-size",
        "attached",
        "with -l, scale sizes by SIZE when printing them; e.g., '--block-size=M'; see SIZE format below",
      ],
      [
        "-c",
        "none",
        "with -lt: sort by, and show, ctime (time of last change of file status information)",
      ],
      ["--color", "optional", "color the output WHEN; more info below"],
      ["-A", "none", "append tar files to an archive"],
      ["--catenate", "none", "append tar files to an archive"],
      ["--concatenate", "none", "append tar files to an archive"],
      ["-N", "none", "only store files newer than DATE-OR-FILE"],
      ["--newer", "attached", "only store files newer than DATE-OR-FILE"],
      ["--after-date", "attached", "only store files newer than DATE-OR-FILE"],
    ]);
    expect(parseHelp(ls).subcommands).toEqual(new Map());
  });

  test("the text on the next line belongs to the flags above", () => {
    expect(flagsOf("  -a, --all\n      Show all.\n\n      More text.\n  -b\n")).toEqual([
      ["-a", "none", "Show all."],
      ["--all", "none", "Show all."],
      ["-b", "none", undefined],
    ]);
  });
});

describe("Rust and Go help", () => {
  test("clap, with values in angle brackets and the text below", () => {
    const help = `Usage: rg [OPTIONS] PATTERN [PATH ...]

Options:
  -e, --regexp <PATTERNS>  A pattern to search for
  -i, --ignore-case
          Search case insensitively. This flag overrides -s.

          More paragraphs.
`;
    expect(flagsOf(help)).toEqual([
      ["-e", "none", "A pattern to search for"],
      ["--regexp", "separate", "A pattern to search for"],
      ["-i", "none", "Search case insensitively."],
      ["--ignore-case", "none", "Search case insensitively."],
    ]);
  });

  test("the Go flag package, with the text after a tab", () => {
    const help =
      'Usage of tool:\n  -name string\n    \tthe name to use (default "x")\n  -v\tbe verbose\n';
    expect(flagsOf(help)).toEqual([
      ["-name", "separate", 'the name to use (default "x")'],
      ["-v", "none", "be verbose"],
    ]);
  });

  test("cobra, with commands and flags", () => {
    const help = `Tool does things.

Available Commands:
  completion  Generate the autocompletion script
  serve, s    Start the server

Flags:
  -h, --help            help for tool
      --config string   config file
`;
    const page = parseHelp(help);
    expect(page.subcommands).toEqual(
      new Map([
        ["completion", "Generate the autocompletion script"],
        ["serve", "Start the server"],
        ["s", "Start the server"],
      ]),
    );
    expect(flagsOf(help)).toEqual([
      ["-h", "none", "help for tool"],
      ["--help", "none", "help for tool"],
      ["--config", "separate", "config file"],
    ]);
  });
});

describe("git's command list", () => {
  test("indented names with their text are subcommands, usage lines are not flags", () => {
    const help = `usage: git [-v | --version] [-h | --help] [-C <path>]
           [--exec-path[=<path>]] <command> [<args>]

start a working area (see also: git help tutorial)
   clone     Clone a repository into a new directory
   init      Create an empty Git repository or reinitialize an existing one
`;
    const page = parseHelp(help);
    expect(page.flags).toEqual([]);
    expect([...page.subcommands.keys()]).toEqual(["clone", "init"]);
  });
});

test("colours and overstrike are removed", () => {
  expect(flagsOf("  \x1b[1m-a\x1b[0m   a\x08all\n")).toEqual([["-a", "none", "all"]]);
});
