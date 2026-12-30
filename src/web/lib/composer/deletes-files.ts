import { tokenize, unquoteWord } from "../../../shared/shell";

export function deletesFiles(line: string): boolean {
  return tokenize(line).tokens.some(
    ({ kind, text }) => kind === "word" && unquoteWord(text) === "rm",
  );
}
