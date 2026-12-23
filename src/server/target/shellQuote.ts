const wordsSafeUnquoted = /^[A-Za-z0-9_/.,:@%+-]+$/;

export function shellCommand(argv: readonly string[]): string {
  return argv.map(quoteShellWord).join(" ");
}

export function quoteShellWord(word: string): string {
  if (wordsSafeUnquoted.test(word)) return word;
  return `'${word.replaceAll("'", `'\\''`)}'`;
}
