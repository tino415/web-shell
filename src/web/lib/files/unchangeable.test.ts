import { describe, expect, it } from "vitest";
import { whyUnchangeable } from "./unchangeable";

const inUse = { home: "/home/dev", shellDirectories: ["/home/dev/app/src", "/etc"] };

describe("an entry Files does not change", () => {
  it.each([
    ["/home", "Your home folder is in here."],
    ["/home/dev", "Your home folder is in here."],
    ["/home/dev/app", "A shell is in this folder. Leave it with cd first."],
    ["/home/dev/app/src", "A shell is in this folder. Leave it with cd first."],
    ["/usr", "Entries right under / are left to the shell."],
    ["/srv/caf�", "This name is not readable text. Use the shell."],
  ])("is %s: %s", (path, why) => {
    expect(whyUnchangeable(path, inUse)).toBe(why);
  });

  it.each(["/home/dev/app/src/main.ts", "/home/dev/app/sr", "/home/dev2/notes", "/etc/hosts"])(
    "is not %s",
    (path) => expect(whyUnchangeable(path, inUse)).toBeUndefined(),
  );

  it("is not refused for a home that nobody knows", () => {
    expect(whyUnchangeable("/home/dev", { home: undefined, shellDirectories: [] })).toBeUndefined();
  });
});
