import { describe, expect, test } from "vitest";
import { lettersLaidOut, type Point } from "./key-layout";
import {
  canBeSwiped,
  isASwipe,
  lettersToSwipe,
  spellingOf,
  wordsSwiped,
  type Spelt,
} from "./swipe-match";

const layout = lettersLaidOut(360);

const trailThrough = (letters: string): Point[] =>
  [...letters].map((letter) => layout.centres[letter]!);
const subcommands = (labels: readonly string[]): Spelt[] =>
  labels.map((label) => ({ label, kind: "subcommand" }));
const swiped = (letters: string, labels: readonly string[]) =>
  wordsSwiped(trailThrough(letters), subcommands(labels), layout).map(({ word, whole }) => ({
    label: word.label,
    whole,
  }));

const gitSubcommands =
  "add am archive bisect blame branch bundle checkout cherry-pick clean clone commit config describe diff fetch format-patch gc grep init log merge mv notes pull push range-diff rebase reflog remote reset restore revert rm shortlog show sparse-checkout stash status submodule switch tag worktree".split(
    " ",
  );

describe("what a word asks of the finger", () => {
  test("its letters a to z, a doubled one once", () => {
    expect(lettersToSwipe("--no-verify")).toBe("noverify");
    expect(lettersToSwipe("commit")).toBe("comit");
    expect(lettersToSwipe("Čaj.txt")).toBe("cajtxt");
  });

  test("two letters at least", () => {
    expect(canBeSwiped({ label: "-v", kind: "flag" })).toBe(false);
    expect(canBeSwiped({ label: "ls", kind: "command" })).toBe(true);
  });

  test("the last part of a path, and any other label whole", () => {
    expect(spellingOf({ label: "src/web/lib/", kind: "directory" })).toBe("lib");
    expect(spellingOf({ label: "a/b.ts", kind: "file" })).toBe("b.ts");
    expect(spellingOf({ label: "origin/main", kind: "value" })).toBe("origin/main");
  });
});

describe("the words a trail spells", () => {
  test.each(gitSubcommands)("%s comes first from a straight trail through its letters", (label) => {
    expect(swiped(lettersToSwipe(label), gitSubcommands)[0]).toEqual({ label, whole: true });
  });

  test("the start of a word finds it", () => {
    expect(swiped("stat", ["status", "commit", "checkout"])).toEqual([
      { label: "status", whole: false },
    ]);
  });

  test("of two spelled alike the one offered earlier comes first", () => {
    expect(swiped("ab", ["ab", "a-b"])[0]!.label).toBe("ab");
    expect(swiped("ab", ["a-b", "ab"])[0]!.label).toBe("a-b");
  });

  test("a file is found by its name", () => {
    const file: Spelt = { label: "src/web/main.ts", kind: "file" };
    const found = wordsSwiped(trailThrough("maints"), [file], layout);
    expect(found).toMatchObject([{ word: file, whole: true }]);
  });

  test("a trail that starts elsewhere finds nothing", () => {
    expect(swiped("po", ["as"])).toEqual([]);
  });

  test("no trail spells no word", () => {
    expect(wordsSwiped([], subcommands(["add"]), layout)).toEqual([]);
  });
});

test("a finger that travels over 0.6 of a key swipes", () => {
  const travelled = (keys: number) => [
    { x: 100, y: 20 },
    { x: 100 + keys * layout.keyWidth, y: 20 },
  ];
  expect(isASwipe(travelled(0.5), layout)).toBe(false);
  expect(isASwipe(travelled(0.7), layout)).toBe(true);
  expect(isASwipe([...travelled(0.5), ...travelled(0.5)], layout)).toBe(false);
});
