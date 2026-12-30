import { appendWord, parseLine, quoteWord } from "../../../shared/shell";

export function lineWithWords(line: string, words: readonly string[]): string {
  return words.reduce((sofar, word) => appendWord(sofar, quoteWord(word)).line, line);
}

export function takesWords(line: string): boolean {
  if (parseLine(line).unfinished) return false;
  const { commands, unfinished } = parseLine(lineWithWords(line, ["word"]));
  const lastCommand = commands.at(-1);
  return !unfinished && lastCommand !== undefined && lastCommand.words.length > 1;
}
