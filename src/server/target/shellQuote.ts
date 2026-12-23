const wordsSafeUnquoted = /^[A-Za-z0-9_/.,:@%+-]+$/;

export function shellCommand(argv: readonly string[]): string {
  return argv.map(quoteShellWord).join(" ");
}

export function quoteShellWord(word: string): string {
  if (wordsSafeUnquoted.test(word)) return word;
  return `'${word.replaceAll("'", `'\\''`)}'`;
}

// sshd hands the command to the account's login shell, which may be fish or csh. A word in single
// quotes reads the same in those as in a POSIX shell as long as it holds no quote, backslash,
// newline or history mark.
const unreadableInSomeShell = /['\\\n!]/;
const plainInEveryShell = /^[A-Za-z0-9_./-]+$/;

export function commandForEveryLoginShell(argv: readonly string[]): string {
  return argv.map(quoteForEveryLoginShell).join(" ");
}

function quoteForEveryLoginShell(word: string): string {
  if (unreadableInSomeShell.test(word)) {
    throw new Error(`cannot be quoted for every login shell: ${JSON.stringify(word)}`);
  }
  return plainInEveryShell.test(word) ? word : `'${word}'`;
}

// Any word goes: each one travels as a printf format in single quotes, with every ASCII sign some
// login shell reads differently in single quotes written as an octal escape, and /bin/sh turns the
// formats back into the words. The underscores around a format keep the trailing newlines that a
// command substitution would drop.
export function commandThroughShForEveryLoginShell(argv: readonly string[]): string {
  const decoder = commandForEveryLoginShell([
    "exec",
    "/bin/sh",
    "-c",
    decodeFormatsThenExec,
    "web-shell-block",
  ]);
  return [decoder, ...argv.map((word) => `'${printfFormatOf(word)}'`)].join(" ");
}

const decodeFormatsThenExec = [
  "count=$#",
  'for format in "$@"; do word=$(printf "_${format}_"); word=${word#_}; set -- "$@" "${word%_}"; done',
  'shift "$count"',
  'exec "$@"',
].join("; ");

const asciiKeptInFormat = /^[A-Za-z0-9 _./,:@+=~^&|;<>(){}[\]*?#"$`-]$/;

function printfFormatOf(word: string): string {
  return [...word].map(formatOfCharacter).join("");
}

function formatOfCharacter(character: string): string {
  if (character === "%") return "%%";
  if (asciiKeptInFormat.test(character) || character.charCodeAt(0) > 0x7f) return character;
  return `\\${character.charCodeAt(0).toString(8).padStart(3, "0")}`;
}
