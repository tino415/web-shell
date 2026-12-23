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
