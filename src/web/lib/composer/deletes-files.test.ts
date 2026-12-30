import { describe, expect, it } from "vitest";
import { deletesFiles } from "./deletes-files";

describe("a line that deletes files", () => {
  it.each([
    "rm -rf -- /home/dev/build",
    "sudo rm a",
    "cd /tmp && rm a",
    "git rm a",
    "'rm' a",
    "\\rm a",
    "ls | xargs rm",
  ])("has rm as a word: %s", (line) => expect(deletesFiles(line)).toBe(true));

  it.each(["mkdir -- /home/dev/rm", "rmdir a", "echo 'rm a'", "ls # rm", "docker run --rm x", ""])(
    "has no such word: %s",
    (line) => expect(deletesFiles(line)).toBe(false),
  );
});
