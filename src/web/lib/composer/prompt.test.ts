import { expect, test } from "vitest";
import { shortDirectory } from "./prompt";

test.each([
  ["/home/demo/src/web-shell", "…/src/web-shell"],
  ["/home/demo", "/home/demo"],
  ["/", "/"],
  ["/srv/", "/srv"],
])("%j is shown as %j", (cwd, shown) => {
  expect(shortDirectory(cwd)).toBe(shown);
});
