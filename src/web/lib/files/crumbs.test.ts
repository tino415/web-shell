import { describe, expect, it } from "vitest";
import { childOf, crumbsOf, parentOf } from "./crumbs";

const home = "/home/dev";

describe("crumbsOf", () => {
  it("starts at home with the full path of each folder", () => {
    expect(crumbsOf("/home/dev/src/web-shell", home)).toEqual([
      { label: "~", path: "/home/dev" },
      { label: "src", path: "/home/dev/src" },
      { label: "web-shell", path: "/home/dev/src/web-shell" },
    ]);
  });

  it.each([
    ["/etc/nginx", ["/", "etc", "nginx"]],
    ["/home/developer", ["/", "home", "developer"]],
    ["/", ["/"]],
  ])("starts at the root for %s", (path, labels) => {
    const crumbs = crumbsOf(path, home);
    expect(crumbs.map((crumb) => crumb.label)).toEqual(labels);
    expect(crumbs.at(-1)?.path).toBe(path);
  });

  it.each([undefined, "/"])("starts at the root when home is %s", (unusable) => {
    expect(crumbsOf("/home", unusable).map((crumb) => crumb.label)).toEqual(["/", "home"]);
  });
});

describe("parentOf and childOf", () => {
  it("goes up to the root and stays there", () => {
    expect(parentOf("/home/dev")).toBe("/home");
    expect(parentOf("/home")).toBe("/");
    expect(parentOf("/")).toBe("/");
  });

  it("joins a name to its folder", () => {
    expect(childOf("/", "etc")).toBe("/etc");
    expect(childOf("/etc", "nginx")).toBe("/etc/nginx");
  });
});
