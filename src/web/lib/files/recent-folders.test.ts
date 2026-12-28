import { afterEach, describe, expect, it } from "vitest";
import { forgetFolders, recallFolders, rememberFolder } from "./recent-folders";

afterEach(() => localStorage.clear());

describe("the folders used last", () => {
  it("come newest first and the ninth pushes out the oldest", () => {
    for (let number = 1; number <= 9; number++) rememberFolder("local", `/${number}`);
    expect(recallFolders("local")).toEqual(["/9", "/8", "/7", "/6", "/5", "/4", "/3", "/2"]);
  });

  it("hold a folder used again once, at the front", () => {
    for (const path of ["/a", "/b", "/a"]) rememberFolder("local", path);
    expect(recallFolders("local")).toEqual(["/a", "/b"]);
  });

  it("are kept apart for two machines", () => {
    rememberFolder("local", "/a");
    rememberFolder("remote", "/b");
    expect(recallFolders("local")).toEqual(["/a"]);
    expect(recallFolders("remote")).toEqual(["/b"]);
  });

  it("are gone once they are forgotten", () => {
    rememberFolder("local", "/a");
    forgetFolders();
    expect(recallFolders("local")).toEqual([]);
  });

  it.each(["not json", "null", "7", '["/a"]', '{"local":"/a"}', '{"local":[1]}'])(
    "are none when the stored value is %s, and can be kept again",
    (stored) => {
      localStorage.setItem("web-shell.folders", stored);
      expect(recallFolders("local")).toEqual([]);
      rememberFolder("local", "/b");
      expect(recallFolders("local")).toEqual(["/b"]);
    },
  );

  it("are none for a machine named as a property every object has", () => {
    expect(recallFolders("constructor")).toEqual([]);
  });
});
