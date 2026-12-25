import { describe, expect, test } from "vitest";
import { isPlainLiteral, quoteWord, unquoteWord } from "./index";

describe("quoteWord", () => {
  test.each([
    ["ls", "ls"],
    ["-rf", "-rf"],
    ["/usr/local/bin", "/usr/local/bin"],
    ["key=value,a:b@c%d+e", "key=value,a:b@c%d+e"],
    ["résumé.pdf", "résumé.pdf"],
    ["", "''"],
    ["a b", "'a b'"],
    ["$HOME", "'$HOME'"],
    ["~", "'~'"],
    ["*.txt", "'*.txt'"],
    ["a\nb", "$'a\\nb'"],
    ["it's\r\n\\n", "$'it\\'s\\r\\n\\\\n'"],
    ["it's", "'it'\\''s'"],
    ["'", "\\'"],
    ["'quoted'", "\\''quoted'\\'"],
    ["#tag", "'#tag'"],
  ])("%j is spelled %j", (text, spelled) => {
    expect(quoteWord(text)).toBe(spelled);
  });

  test.each([
    "",
    " ",
    "a b",
    "it's",
    "'",
    "''",
    '"double"',
    "back\\slash",
    "line\nbreak",
    "tab\there",
    "-n",
    "--name=value with space",
    "$HOME/$(id)`x`",
    "~user",
    "*?[a]{b,c}",
    "a;b|c&d<e>f(g)",
    "#",
    "!bang",
    "über ñ 中文 😀",
    "\u0000\u0007\u001b",
    "'\\''",
    "trailing\\",
  ])("unquoteWord(quoteWord(%j)) gives the text back", (text) => {
    const quoted = quoteWord(text);
    expect(unquoteWord(quoted)).toBe(text);
    expect(isPlainLiteral(quoted)).toBe(true);
  });
});

describe("unquoteWord", () => {
  test.each([
    ["plain", "plain"],
    ["'a b'", "a b"],
    ['"a \\"b\\" \\\\ \\d \\$"', 'a "b" \\ \\d $'],
    ["a\\ b\\;c", "a b;c"],
    ["$'a\\nb\\x41\\u00e9\\'\\101\\cA'", "a\nbAé'A\u0001"],
    ['$"locale"', "locale"],
    ['"$HOME/x"', "$HOME/x"],
    ["~/*.txt", "~/*.txt"],
    ["${a:-'b c'}", "${a:-'b c'}"],
    ["$(echo 'x y')", "$(echo 'x y')"],
    ['"unterminated', "unterminated"],
    ["'unterminated", "unterminated"],
    ["dangling\\", "dangling"],
    ["line\\\ncontinued", "linecontinued"],
    ["mixed\"dou\"'sin'gle", "mixeddousingle"],
  ])("%j is %j", (raw, literal) => {
    expect(unquoteWord(raw)).toBe(literal);
  });
});

describe("isPlainLiteral", () => {
  test.each(["abc", "'a $b'", '"a b"', "a\\*", "$'x\\ty'", '""', "[", "{}", "a~b", "a=b"])(
    "%j is a plain literal",
    (raw) => {
      expect(isPlainLiteral(raw)).toBe(true);
    },
  );

  test.each([
    "$x",
    '"$x"',
    "${x}",
    "*.txt",
    "a?",
    "[ab]",
    "~",
    "~/x",
    "`id`",
    '"`id`"',
    "$(id)",
    "{a,b}",
    "{1..3}",
    "@(a|b)",
    "<(ls)",
    '"unterminated',
    "a b",
  ])("%j is not a plain literal", (raw) => {
    expect(isPlainLiteral(raw)).toBe(false);
  });
});
