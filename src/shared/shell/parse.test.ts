import { describe, expect, test } from "vitest";
import { parseLine, type ParsedLine } from "./index";

const wordsOf = (parsed: ParsedLine) => parsed.commands.map((c) => c.words.map((w) => w.text));
const tokenPairs = (line: string) => parseLine(line).tokens.map((t) => [t.kind, t.text]);

describe("words", () => {
  test("plain words carry their spans", () => {
    expect(parseLine("ls -la /tmp").tokens).toEqual([
      { kind: "word", start: 0, end: 2, text: "ls" },
      { kind: "word", start: 3, end: 6, text: "-la" },
      { kind: "word", start: 7, end: 11, text: "/tmp" },
    ]);
  });

  test("single quotes keep spaces and operators inside one word", () => {
    expect(wordsOf(parseLine("echo 'a | b; c' d"))).toEqual([["echo", "'a | b; c'", "d"]]);
  });

  test("double quotes hold escapes, variables, parameters, substitutions and backticks", () => {
    const word = '"a \\"b\\" $x ${y:-z} $(date "+%s") `id`"';
    expect(wordsOf(parseLine(`echo ${word} e`))).toEqual([["echo", word, "e"]]);
  });

  test("command substitution nests to any depth", () => {
    const word = '$(a $(b "$(c ")")" | d) $(e))';
    expect(wordsOf(parseLine(`echo ${word} f`))).toEqual([["echo", word, "f"]]);
  });

  test("ANSI-C quotes keep an escaped quote inside", () => {
    expect(wordsOf(parseLine("printf $'a\\'b; c' d"))).toEqual([["printf", "$'a\\'b; c'", "d"]]);
  });

  test("a backslash escapes a space or an operator outside quotes", () => {
    expect(wordsOf(parseLine("touch a\\ b c\\;d"))).toEqual([["touch", "a\\ b", "c\\;d"]]);
  });

  test("tildes and globs stay inside their words", () => {
    expect(wordsOf(parseLine("ls ~/*.txt [ab]? {x,y}"))).toEqual([
      ["ls", "~/*.txt", "[ab]?", "{x,y}"],
    ]);
  });

  test("a process substitution is one word", () => {
    expect(wordsOf(parseLine("diff <(ls a) >(cat)"))).toEqual([["diff", "<(ls a)", ">(cat)"]]);
  });

  test("an extglob group is one word", () => {
    expect(wordsOf(parseLine("ls @(a|b).txt"))).toEqual([["ls", "@(a|b).txt"]]);
  });

  test("a hash inside a word is not a comment", () => {
    expect(tokenPairs("echo a#b")).toEqual([
      ["word", "echo"],
      ["word", "a#b"],
    ]);
  });
});

describe("operators", () => {
  test("pipes and lists split simple commands", () => {
    const parsed = parseLine("a | b |& c && d || e ; f & g");
    expect(wordsOf(parsed)).toEqual([["a"], ["b"], ["c"], ["d"], ["e"], ["f"], ["g"]]);
    expect(parsed.tokens.filter((t) => t.kind === "operator").map((t) => t.text)).toEqual([
      "|",
      "|&",
      "&&",
      "||",
      ";",
      "&",
    ]);
    expect(parsed.structured).toBe(true);
  });

  test("operators need no surrounding spaces", () => {
    expect(wordsOf(parseLine("a|b&&c;d"))).toEqual([["a"], ["b"], ["c"], ["d"]]);
  });

  test("subshell parentheses are operators around commands", () => {
    const parsed = parseLine("(cd x && make) | tee log");
    expect(wordsOf(parsed)).toEqual([["cd", "x"], ["make"], ["tee", "log"]]);
    expect(parsed.tokens[0]).toEqual({ kind: "operator", start: 0, end: 1, text: "(" });
    expect(parsed.structured).toBe(true);
  });

  test("a newline separates commands", () => {
    expect(wordsOf(parseLine("ls\npwd"))).toEqual([["ls"], ["pwd"]]);
  });

  test("each simple command records the span it covers", () => {
    const line = "FOO=1 cat a > b | grep x";
    const [cat, grep] = parseLine(line).commands;
    expect(line.slice(cat!.start, cat!.end)).toBe("FOO=1 cat a > b");
    expect(line.slice(grep!.start, grep!.end)).toBe("grep x");
  });
});

describe("redirects", () => {
  test("each redirect takes the next word as its target", () => {
    const parsed = parseLine('cmd > out 2>> err < in &> all <<< "here string" >| clobber');
    const [command] = parsed.commands;
    expect(command!.words.map((w) => w.text)).toEqual(["cmd"]);
    expect(command!.redirects.map((r) => [r.operator.text, r.target?.text])).toEqual([
      [">", "out"],
      ["2>>", "err"],
      ["<", "in"],
      ["&>", "all"],
      ["<<<", '"here string"'],
      [">|", "clobber"],
    ]);
    expect(parsed.structured).toBe(true);
  });

  test("a descriptor duplication is one token with no target", () => {
    const [command] = parseLine("make 2>&1 3>&- x").commands;
    expect(command!.redirects.map((r) => [r.operator.text, r.target])).toEqual([
      ["2>&1", null],
      ["3>&-", null],
    ]);
    expect(command!.words.map((w) => w.text)).toEqual(["make", "x"]);
  });

  test("a redirect may touch the words around it", () => {
    expect(tokenPairs("echo hi>out")).toEqual([
      ["word", "echo"],
      ["word", "hi"],
      ["redirect", ">"],
      ["word", "out"],
    ]);
  });

  test("a number is a descriptor only when the operator touches it", () => {
    const [command] = parseLine("echo 2 > x").commands;
    expect(command!.words.map((w) => w.text)).toEqual(["echo", "2"]);
    expect(command!.redirects[0]!.operator.text).toBe(">");
  });

  test("a redirect may come before the command name", () => {
    const [command] = parseLine("> out echo hi").commands;
    expect(command!.words.map((w) => w.text)).toEqual(["echo", "hi"]);
    expect(command!.start).toBe(0);
  });
});

describe("comments and assignments", () => {
  test("a comment runs to the end of the line", () => {
    const parsed = parseLine("ls -l # list it; all");
    expect(parsed.tokens.at(-1)).toEqual({
      kind: "comment",
      start: 6,
      end: 20,
      text: "# list it; all",
    });
    expect(wordsOf(parsed)).toEqual([["ls", "-l"]]);
  });

  test("assignments before the command name are prefixes, after it arguments", () => {
    const parsed = parseLine('FOO=1 BAR="x y" cmd A=2');
    const [command] = parsed.commands;
    expect(command!.assignments.map((a) => a.text)).toEqual(["FOO=1", 'BAR="x y"']);
    expect(command!.words.map((w) => w.text)).toEqual(["cmd", "A=2"]);
    expect(parsed.tokens.map((t) => t.kind)).toEqual(["assignment", "assignment", "word", "word"]);
  });

  test("a line of assignments alone is a command with no words", () => {
    const [command] = parseLine("A=1 B+=2").commands;
    expect(command!.assignments.map((a) => a.text)).toEqual(["A=1", "B+=2"]);
    expect(command!.words).toEqual([]);
  });
});

describe("structure", () => {
  test.each([
    "for f in *; do echo $f; done",
    "while true; do :; done",
    "until false; do :; done",
    "if test -f x; then cat x; else echo no; fi",
    "case $x in a) echo a;; esac",
    "function f { :; }",
    "f() { :; }",
    "{ ls; }",
    "[[ -f x ]]",
    "(( i++ ))",
    "! grep x",
    "select x in a b; do :; done",
    "cat <<EOF\nhi\nEOF",
    "a=(1 2 3)",
    "ls )",
  ])("%j is not structured", (line) => {
    expect(parseLine(line).structured).toBe(false);
  });

  test.each([
    "ls -la",
    "FOO=1 make -j4 2>&1 | tee log && echo ok; echo $((1 + 2))",
    "(cd /tmp && ls) > out",
    'echo "$(for f in *; do echo $f; done)"',
    "time make",
  ])("%j is structured", (line) => {
    expect(parseLine(line).structured).toBe(true);
  });

  test("compound commands are still split into the simple commands inside", () => {
    expect(wordsOf(parseLine("for f in *; do echo $f; done"))).toEqual([
      ["for", "f", "in", "*"],
      ["echo", "$f"],
    ]);
  });

  test("a keyword still being typed at the end of the line is a command name", () => {
    const parsed = parseLine("do");
    expect(parsed.structured).toBe(true);
    expect(wordsOf(parsed)).toEqual([["do"]]);
    expect(parseLine("do ").structured).toBe(false);
  });

  test("a here-document body is one token and the commands after it are parsed", () => {
    expect(tokenPairs("cat <<'EOF'\nit's $here\nEOF\necho done")).toEqual([
      ["word", "cat"],
      ["redirect", "<<"],
      ["word", "'EOF'"],
      ["operator", "\n"],
      ["heredoc-body", "it's $here\nEOF"],
      ["operator", "\n"],
      ["word", "echo"],
      ["word", "done"],
    ]);
  });

  test("a tab-stripping here-document ends at an indented delimiter", () => {
    const parsed = parseLine("cat <<-END\n\tbody\n\tEND\nls");
    expect(wordsOf(parsed)).toEqual([["cat"], ["ls"]]);
    expect(parsed.unfinished).toBe(false);
  });
});

describe("unfinished lines", () => {
  test.each([
    'echo "abc',
    "echo 'abc",
    "echo $'abc",
    "ls |",
    "ls &&",
    "ls ||\n",
    "(cd x",
    "echo >",
    "echo $(ls",
    "echo ${HOME",
    "echo `ls",
    "ls \\",
    "ls \\\n",
    "cat <<EOF",
    "cat <<EOF\nbody",
  ])("%j is unfinished", (line) => {
    expect(parseLine(line).unfinished).toBe(true);
  });

  test.each(["", "ls", "ls &", "ls;", "echo 'a' \"b\" $(c)", "ls # it's"])(
    "%j is finished",
    (line) => {
      expect(parseLine(line).unfinished).toBe(false);
    },
  );
});
