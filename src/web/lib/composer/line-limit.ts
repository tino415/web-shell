import { maxLineLength } from "../../../shared/line-limit";

export function fitsSavedCommands(line: string): boolean {
  return line.length <= maxLineLength;
}
