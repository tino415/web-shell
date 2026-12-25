import { describe, expect, test } from "vitest";
import { maxLineLength } from "../../../shared/line-limit";
import { parseLine } from "../../../shared/shell";
import {
  appendPickedWord,
  gapAfterWordAtCursor,
  insertLiteralWord,
  insertOperator,
  insertWordAtCursor,
  removeTokenBeforeCursor,
  replaceTokenKeepingCursor,
  replaceWordAtCursor,
  withGapAtCursor,
  withoutTrailingGap,
  wordAtCursor,
} from "./line-edits";

const atEnd = (line: string) => ({ line, cursor: line.length });
const at = (marked: string) => ({
  line: marked.replace("|", ""),
  cursor: marked.indexOf("|"),
});
const tokenAt = (line: string, index: number) => parseLine(line).tokens[index]!;

describe("wordAtCursor", () => {
  test.each([
    ["git ch", 6, { start: 4, end: 6, raw: "ch" }],
    ["git ", 4, { start: 4, end: 4, raw: "" }],
    ["", 0, { start: 0, end: 0, raw: "" }],
    ["git checkout", 6, { start: 4, end: 6, raw: "ch" }],
  ])("in %j at %i is %j", (line, cursor, expected) => {
    expect(wordAtCursor({ line, cursor })).toEqual(expected);
  });
});

describe("replaceWordAtCursor", () => {
  test("replaces the word being built with what the filter holds", () => {
    expect(replaceWordAtCursor(atEnd("git ch"), "che")).toEqual(atEnd("git che"));
  });

  test("starts a word after a space", () => {
    expect(replaceWordAtCursor(atEnd("git "), "c")).toEqual(atEnd("git c"));
  });

  test("a trailing space ends the word", () => {
    expect(replaceWordAtCursor(atEnd("git ch"), "checkout ")).toEqual(atEnd("git checkout "));
  });

  test("keeps the rest of the line after the cursor", () => {
    expect(replaceWordAtCursor({ line: "git c main", cursor: 5 }, "co")).toEqual({
      line: "git co main",
      cursor: 6,
    });
  });
});

describe("insertLiteralWord", () => {
  test("quotes the text as one word and leaves a gap after it", () => {
    expect(insertLiteralWord(atEnd("git commit -m "), "fix the build")).toEqual(
      atEnd("git commit -m 'fix the build' "),
    );
  });

  test("a single quote inside survives", () => {
    expect(insertLiteralWord(atEnd("echo "), "it's").line).toBe("echo 'it'\\''s' ");
  });

  test("a plain word goes in bare", () => {
    expect(insertLiteralWord(atEnd("grep "), "TODO").line).toBe("grep TODO ");
  });

  test("an empty text becomes an empty argument", () => {
    expect(insertLiteralWord(atEnd("echo "), "").line).toBe("echo '' ");
  });

  test("replaces the word being built", () => {
    expect(insertLiteralWord(atEnd("grep fo"), "foo bar").line).toBe("grep 'foo bar' ");
  });

  test("goes in at the insertion point", () => {
    expect(insertLiteralWord({ line: "grep  src", cursor: 5 }, "a b")).toEqual({
      line: "grep 'a b' src",
      cursor: 11,
    });
  });
});

describe("insertOperator", () => {
  test.each([
    ["ls -l", "|", "ls -l | "],
    ["ls -l ", "&&", "ls -l && "],
    ["make", ";", "make ; "],
    ["echo hi", ">", "echo hi > "],
    ["", "|", "| "],
  ])("%j with %j gives %j", (line, operator, expected) => {
    expect(insertOperator(atEnd(line), operator)).toEqual(atEnd(expected));
  });

  test("goes in at the insertion point", () => {
    expect(insertOperator({ line: "ls  grep x", cursor: 3 }, "|")).toEqual({
      line: "ls | grep x",
      cursor: 5,
    });
  });
});

describe("removeTokenBeforeCursor", () => {
  test.each([
    ["git checkout main ", "git checkout "],
    ["git checkout main", "git checkout"],
    ["ls | ", "ls "],
    ["ls", ""],
    ["", ""],
  ])("%j becomes %j", (line, expected) => {
    expect(removeTokenBeforeCursor(atEnd(line))).toEqual(atEnd(expected));
  });

  test("removes the token before an insertion point inside the line", () => {
    expect(removeTokenBeforeCursor({ line: "a b c", cursor: 3 })).toEqual({
      line: "a c",
      cursor: 2,
    });
  });
});

describe("replaceTokenKeepingCursor", () => {
  test("a swap keeps the insertion point at the end", () => {
    const line = "git checkout main ";
    expect(replaceTokenKeepingCursor(atEnd(line), tokenAt(line, 1), "switch")).toEqual(
      atEnd("git switch main "),
    );
  });

  test("a swap before the insertion point moves it by the change in length", () => {
    const line = "git checkout main";
    expect(replaceTokenKeepingCursor({ line, cursor: 13 }, tokenAt(line, 1), "sw")).toEqual({
      line: "git sw main",
      cursor: 7,
    });
  });

  test("a swap after the insertion point leaves it alone", () => {
    const line = "git checkout main";
    expect(replaceTokenKeepingCursor({ line, cursor: 3 }, tokenAt(line, 2), "dev")).toEqual({
      line: "git checkout dev",
      cursor: 3,
    });
  });

  test("an empty text deletes the token", () => {
    const line = "git checkout main";
    expect(replaceTokenKeepingCursor(atEnd(line), tokenAt(line, 1), "")).toEqual(atEnd("git main"));
  });
});

describe("withGapAtCursor", () => {
  test.each([
    ["git status", "git status "],
    ["git status ", "git status "],
    ["", ""],
    ["ls |", "ls | "],
  ])("%j becomes %j", (line, expected) => {
    expect(withGapAtCursor(atEnd(line))).toEqual(atEnd(expected));
  });

  test("steps over a space that is already there", () => {
    expect(withGapAtCursor({ line: "git checkout main", cursor: 3 })).toEqual({
      line: "git checkout main",
      cursor: 4,
    });
  });

  test("opens a gap between two joined tokens", () => {
    expect(withGapAtCursor({ line: "ls|wc", cursor: 2 })).toEqual({ line: "ls |wc", cursor: 3 });
  });
});

describe("gapAfterWordAtCursor", () => {
  test.each([
    ["cat $'two\\n|lines' rest", "cat $'two\\nlines' |rest"],
    ["cat my|file\\ name", "cat myfile\\ name |"],
    ["cat |rest", "cat |rest"],
    ["cat 'un|finished", "cat 'un|finished"],
  ])("%j becomes %j", (before, after) => {
    expect(gapAfterWordAtCursor(at(before))).toEqual(at(after));
  });
});

describe("withoutTrailingGap", () => {
  test.each([
    ["git checkout main ", "git checkout main"],
    ["ls  \t", "ls"],
    ["touch a\\ ", "touch a\\ "],
    ["touch a\\  ", "touch a\\ "],
    ["", ""],
  ])("%j runs as %j", (line, ran) => {
    expect(withoutTrailingGap(line)).toBe(ran);
  });
});

describe("appendPickedWord", () => {
  test.each([
    ["git add", "src/app.ts", "git add src/app.ts "],
    ["git add ", "src/app.ts", "git add src/app.ts "],
    ["", "src/app.ts", "src/app.ts "],
    ["cat", "my notes.txt", "cat 'my notes.txt' "],
    ["echo", "$HOME", "echo '$HOME' "],
    ["ls", "~/src", "ls ~/src "],
    ["ls", "~/my dir", "ls ~/'my dir' "],
    ["cd", "~", "cd ~ "],
    ["echo", "~user", "echo '~user' "],
  ])("%j with %j reads %j", (line, text, expected) => {
    expect(appendPickedWord(line, text)).toBe(expected);
  });

  test.each([
    ["ls &&", "make", "ls && make "],
    ["echo $(cat", "a&b", "echo $(cat 'a&b' "],
    ["touch a\\ ", "b", "touch a\\  b "],
  ])("%j takes %j as a word of its own: %j", (line, text, expected) => {
    expect(appendPickedWord(line, text)).toBe(expected);
  });

  test.each(['git commit -m "see ', "echo 'see ", "echo foo\\", "echo ${x:-", "ls # all "])(
    "%j takes no word, since it would join what is unfinished",
    (line) => {
      expect(appendPickedWord(line, "$(reboot)")).toBeUndefined();
    },
  );

  test("a word that takes the line over the limit is refused", () => {
    expect(appendPickedWord("cat", "x".repeat(maxLineLength))).toBeUndefined();
    const longest = "x".repeat(maxLineLength - "cat  ".length);
    expect(appendPickedWord("cat", longest)).toHaveLength(maxLineLength);
  });
});

describe("insertWordAtCursor", () => {
  test.each([
    ["|", "a.txt|"],
    ["cat|", "cat a.txt|"],
    ["cat |", "cat a.txt|"],
    ["cp| destination", "cp a.txt| destination"],
    ["cp |destination", "cp a.txt| destination"],
    ["cp dest|ination", "cp destination a.txt|"],
    ["|cat", "a.txt| cat"],
    ["grep 'two w|ords' -r", "grep 'two words' a.txt| -r"],
    ["cat |; ls", "cat a.txt| ; ls"],
    ["echo $(cat|) done", "echo $(cat a.txt| ) done"],
    ["echo $(ca|t b) done", "echo $(cat a.txt| b) done"],
    ["touch a\\ | b", "touch a\\  a.txt| b"],
    ["echo `ls src|` && rm x", "echo `ls src a.txt| ` && rm x"],
    ["echo `ls s|rc` && rm x", "echo `ls src a.txt| ` && rm x"],
    ['echo "$(ls s|rc)" x', 'echo "$(ls src a.txt| )" x'],
    ["files=(one |two)", "files=(one a.txt| two)"],
    ["files=(o|ne two)", "files=(one a.txt| two)"],
    ["files=(one |", "files=(one a.txt|"],
    ["files=(one) |", "files=(one) a.txt|"],
    ["make 2|> err.log", "make a.txt| 2> err.log"],
    ["make &|& ls", "make && a.txt| ls"],
    ["cp my|file\\ name dest/", "cp myfile\\ name a.txt| dest/"],
    ["cat |\u00a0notes", "cat a.txt| \u00a0notes"],
  ])("%j takes a file as %j", (before, after) => {
    expect(insertWordAtCursor(at(before), "a.txt")).toEqual(at(after));
  });

  test.each([
    "cat b\\|",
    'echo "see |',
    "echo $(cat 'b|",
    "ls # a|ll",
    "files=('one |",
    "cat <<E\nte|xt\nE",
  ])("%j takes no file, since it would join what is unfinished", (before) => {
    expect(insertWordAtCursor(at(before), "a.txt")).toBeUndefined();
  });

  test("a file that takes the line over the limit is refused", () => {
    const longest = "x".repeat(maxLineLength - "cat ".length);
    expect(insertWordAtCursor(at("cat|"), longest)?.line).toHaveLength(maxLineLength);
    expect(insertWordAtCursor(at("cat|"), longest + "x")).toBeUndefined();
  });
});
