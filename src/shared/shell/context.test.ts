import { describe, expect, test } from "vitest";
import { completionContext } from "./index";

const atEnd = (line: string) => completionContext(line, line.length);

const atMarker = (marked: string) => {
  const cursor = marked.indexOf("‸");
  return completionContext(marked.slice(0, cursor) + marked.slice(cursor + 1), cursor);
};

describe("command and argument positions", () => {
  test("an empty line asks for a command", () => {
    expect(atEnd("")).toEqual({
      position: "command",
      commandStart: 0,
      commandLine: "",
      commandWords: [],
      wordIndex: 0,
      word: { start: 0, end: 0, raw: "", unquoted: "", quote: "none" },
    });
  });

  test("the first word is a command name", () => {
    const context = atEnd("gi");
    expect(context.position).toBe("command");
    expect(context.word).toEqual({ start: 0, end: 2, raw: "gi", unquoted: "gi", quote: "none" });
  });

  test("a later word is an argument", () => {
    expect(atEnd("git ch")).toMatchObject({
      position: "argument",
      commandStart: 0,
      commandLine: "git ch",
      commandWords: ["git"],
      wordIndex: 1,
      word: { start: 4, end: 6, raw: "ch" },
    });
  });

  test("after a space the word is empty and sits at the cursor", () => {
    expect(atEnd("git ")).toMatchObject({
      position: "argument",
      commandWords: ["git"],
      wordIndex: 1,
      word: { start: 4, end: 4, raw: "", unquoted: "" },
    });
  });

  test("a cursor in the middle of a word ends the word at the cursor", () => {
    expect(completionContext("git checkout main", 6)).toMatchObject({
      position: "argument",
      commandLine: "git ch",
      word: { start: 4, end: 6, raw: "ch" },
    });
  });

  test("command words are unquoted", () => {
    expect(atEnd("git 'commit' \"--am\"end ").commandWords).toEqual(["git", "commit", "--amend"]);
  });

  test("a cursor past the end or before the start is clamped", () => {
    expect(completionContext("ls -l", 99).word.raw).toBe("-l");
    expect(completionContext("ls -l", -3).position).toBe("command");
  });
});

describe("a multi-stage pipeline", () => {
  const line = "FOO=1 cat a.txt | grep -i foo && sort -u > out; echo done";

  test.each([
    ["FOO=1 ca‸t a.txt | grep -i foo && sort -u > out; echo done", "command", "ca", []],
    ["FOO=1 cat a.t‸xt | grep -i foo && sort -u > out; echo done", "argument", "cat a.t", ["cat"]],
    ["FOO=1 cat a.txt |‸ grep -i foo && sort -u > out; echo done", "command", "", []],
    ["FOO=1 cat a.txt | grep -i‸ foo && sort -u > out; echo done", "argument", "grep -i", ["grep"]],
    ["FOO=1 cat a.txt | grep -i foo && ‸sort -u > out; echo done", "command", "", []],
    ["FOO=1 cat a.txt | grep -i foo && so‸rt -u > out; echo done", "command", "so", []],
    [
      "FOO=1 cat a.txt | grep -i foo && sort -u > o‸ut; echo done",
      "redirect-target",
      "sort -u > o",
      ["sort", "-u"],
    ],
    ["FOO=1 cat a.txt | grep -i foo && sort -u > out; ec‸ho done", "command", "ec", []],
    ["FOO=1 cat a.txt | grep -i foo && sort -u > out; echo do‸ne", "argument", "echo do", ["echo"]],
  ] as const)("%j", (marked, position, commandLine, commandWords) => {
    expect(marked.replace("‸", "")).toBe(line);
    const context = atMarker(marked);
    expect(context.position).toBe(position);
    expect(context.commandLine).toBe(commandLine);
    expect(context.commandWords).toEqual(commandWords);
    expect(line.slice(context.commandStart, marked.indexOf("‸"))).toBe(commandLine);
  });
});

describe("after operators", () => {
  test.each([
    ["ls|", 3],
    ["ls | ", 5],
    ["ls &&", 5],
    ["ls; ", 4],
    ["ls &", 4],
    ["(", 1],
    ["(cd x; ", 7],
    ["ls\n", 3],
  ])("%j asks for a command", (line, commandStart) => {
    expect(atEnd(line)).toMatchObject({ position: "command", commandStart, commandLine: "" });
  });

  test("an argument inside a subshell belongs to the command in it", () => {
    expect(atEnd("(cd /tm")).toMatchObject({ position: "argument", commandWords: ["cd"] });
  });

  test("assignment prefixes are left out of the command line", () => {
    expect(atEnd("FOO=1 BAR=2 make CC=gcc ta")).toMatchObject({
      position: "argument",
      commandStart: 12,
      commandLine: "make CC=gcc ta",
      commandWords: ["make", "CC=gcc"],
      wordIndex: 2,
    });
    expect(atEnd("FOO=1 ma")).toMatchObject({ position: "command", commandLine: "ma" });
  });

  test("an assignment value has no completion position", () => {
    expect(atEnd("FOO=ba").position).toBe("none");
  });

  test("an assignment value is offered as a word of its own", () => {
    expect(atEnd("FOO=/us")).toMatchObject({
      position: "none",
      word: { start: 0, raw: "FOO=/us" },
      assignmentValue: { start: 4, end: 7, raw: "/us", unquoted: "/us", quote: "none" },
    });
    expect(atEnd("A=1 B+='my fi").assignmentValue).toEqual({
      start: 7,
      end: 13,
      raw: "'my fi",
      unquoted: "my fi",
      quote: "single",
    });
    expect(atEnd("FOO=").assignmentValue).toMatchObject({ start: 4, raw: "", unquoted: "" });
  });

  test("only an assignment prefix has an assignment value", () => {
    expect(atEnd("make CC=gc").assignmentValue).toBeUndefined();
    expect(atEnd("FOO=1 ma").assignmentValue).toBeUndefined();
    expect(atEnd("FOO=${PATH:-/u").assignmentValue).toBeUndefined();
    expect(atEnd("FOO=$HO").assignmentValue).toBeUndefined();
  });

  test("a keyword before a command does not belong to it", () => {
    expect(atEnd("for f in *; do ec")).toMatchObject({ position: "command", commandLine: "ec" });
    expect(atEnd("if gre")).toMatchObject({ position: "command", commandLine: "gre" });
  });

  test("a keyword being typed may still become a command name", () => {
    expect(atEnd("do")).toMatchObject({ position: "command", commandLine: "do" });
  });
});

describe("command substitution", () => {
  test("after $( the command inside is completed", () => {
    expect(atEnd("echo $(")).toMatchObject({
      position: "command",
      commandStart: 7,
      commandLine: "",
    });
    expect(atEnd("echo $(gi")).toMatchObject({
      position: "command",
      commandStart: 7,
      commandLine: "gi",
    });
  });

  test("inside double quotes", () => {
    expect(atEnd('echo "$(git ch')).toMatchObject({
      position: "argument",
      commandStart: 8,
      commandLine: "git ch",
      commandWords: ["git"],
      word: { quote: "none" },
    });
  });

  test("nested to any depth", () => {
    expect(atEnd('a $(b "$(c $(d e')).toMatchObject({
      position: "argument",
      commandLine: "d e",
      commandWords: ["d"],
    });
  });

  test("a pipeline inside a substitution", () => {
    expect(atEnd("x=$(ls | gr")).toMatchObject({ position: "command", commandLine: "gr" });
  });

  test("a cursor inside a closed substitution in the middle of a line", () => {
    expect(atMarker("echo $(ls -‸l) foo")).toMatchObject({
      position: "argument",
      commandLine: "ls -",
      commandWords: ["ls"],
    });
  });

  test("backticks and process substitution", () => {
    expect(atEnd("echo `gi")).toMatchObject({ position: "command", commandLine: "gi" });
    expect(atEnd("diff <(ls -")).toMatchObject({ position: "argument", commandWords: ["ls"] });
  });

  test("after a closed substitution the outer command continues", () => {
    expect(atEnd("echo $(date) ")).toMatchObject({
      position: "argument",
      commandWords: ["echo", "$(date)"],
    });
  });
});

describe("quotes at the cursor", () => {
  test("an unterminated double quote", () => {
    expect(atEnd('cat "my fi').word).toEqual({
      start: 4,
      end: 10,
      raw: '"my fi',
      unquoted: "my fi",
      quote: "double",
    });
  });

  test("an unterminated single quote", () => {
    expect(atEnd("cat 'my $fi").word).toMatchObject({ unquoted: "my $fi", quote: "single" });
    expect(atEnd("cat 'my $fi").position).toBe("argument");
  });

  test("an unterminated ANSI-C quote", () => {
    expect(atEnd("cat $'a\\tb").word).toMatchObject({ unquoted: "a\tb", quote: "single" });
  });

  test("a backslash-escaped space", () => {
    expect(atEnd("cat my\\ fi").word).toMatchObject({ unquoted: "my fi", quote: "none" });
  });

  test("a quote that opens in the middle of a word", () => {
    expect(atEnd('cat dir/"my fi').word).toMatchObject({ unquoted: "dir/my fi", quote: "double" });
  });

  test("a cursor inside a closed quote", () => {
    expect(atMarker('cat "my f‸ile" x').word).toMatchObject({ unquoted: "my f", quote: "double" });
  });

  test("a closed quote is not open at the cursor", () => {
    expect(atEnd('cat "my"fi').word).toMatchObject({ unquoted: "myfi", quote: "none" });
  });
});

describe("variables", () => {
  test("a $NAME being typed", () => {
    expect(atEnd("echo $HO")).toMatchObject({
      position: "variable",
      commandWords: ["echo"],
      word: { start: 5, end: 8, raw: "$HO", unquoted: "HO", quote: "none" },
    });
  });

  test("a lone dollar", () => {
    expect(atEnd("echo $").word).toMatchObject({ raw: "$", unquoted: "" });
    expect(atEnd("echo $").position).toBe("variable");
  });

  test("a braced name inside double quotes", () => {
    expect(atEnd('echo "${PA')).toMatchObject({
      position: "variable",
      word: { start: 6, raw: "${PA", unquoted: "PA", quote: "double" },
    });
  });

  test("a variable in the middle of a word", () => {
    expect(atEnd("ls $HOME/x$SU").word).toMatchObject({ start: 10, raw: "$SU", unquoted: "SU" });
  });

  test("a variable in a redirect target or an assignment value", () => {
    expect(atEnd("ls > $TM").position).toBe("variable");
    expect(atEnd("FOO=$HO").position).toBe("variable");
  });

  test("a dollar that does not expand is no variable", () => {
    expect(atEnd("echo '$HO").position).toBe("argument");
    expect(atEnd("echo \\$HO").position).toBe("argument");
    expect(atEnd("echo $HOME/").position).toBe("argument");
  });

  test("the operand of a parameter expansion has no position", () => {
    expect(atEnd("echo ${PATH:-/u").position).toBe("none");
  });
});

describe("redirect targets", () => {
  test.each(["ls > ", "ls >", "ls 2>", "ls >> lo", "ls &>", "ls < in", "cat <<< wo", "> fi"])(
    "%j",
    (line) => {
      expect(atEnd(line).position).toBe("redirect-target");
    },
  );

  test("after a descriptor duplication the next word is an argument", () => {
    expect(atEnd("ls 2>&1 ").position).toBe("argument");
  });

  test("the redirect does not count as a command word", () => {
    expect(atEnd("sort > out -").commandWords).toEqual(["sort"]);
  });
});

describe("no position", () => {
  test("inside a comment", () => {
    expect(atEnd("ls # foo")).toMatchObject({ position: "none", commandLine: "" });
  });

  test("inside a here-document body", () => {
    expect(atEnd("cat <<EOF\nsome te").position).toBe("none");
  });
});
