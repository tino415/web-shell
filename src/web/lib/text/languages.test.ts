import { describe, expect, it } from "vitest";
import { languageOfMode, languageOfPath, languages } from "./languages";

describe("languages", () => {
  it.each([
    ["/a/app.ts", "typescript-mode"],
    ["/a/App.tsx", "typescript-mode"],
    ["/a/app.js", "js-mode"],
    ["/a/package.json", "json-mode"],
    ["/a/README.md", "markdown-mode"],
    ["/a/index.html", "html-mode"],
    ["/a/app.css", "css-mode"],
    ["/a/main.py", "python-mode"],
    ["/a/main.rs", "rust-mode"],
    ["/a/main.go", "go-mode"],
    ["/a/Main.java", "java-mode"],
    ["/a/main.c", "c-mode"],
    ["/a/main.cpp", "c++-mode"],
    ["/a/query.sql", "sql-mode"],
    ["/a/feed.xml", "xml-mode"],
    ["/a/compose.yaml", "yaml-mode"],
    ["/a/mix.exs", "elixir-mode"],
    ["/a/run.sh", "sh-mode"],
    ["/home/u/.bashrc", "sh-mode"],
    ["/a/Cargo.toml", "toml-mode"],
    ["/a/Dockerfile", "dockerfile-mode"],
    ["/a/init.el", "lisp-mode"],
    ["/a/code.lisp", "lisp-mode"],
    ["/a/default.nix", "nix-mode"],
    ["/a/app.rb", "ruby-mode"],
    ["/a/init.lua", "lua-mode"],
    ["/a/fix.patch", "diff-mode"],
    ["/a/setup.ini", "conf-mode"],
    ["/a/notes.txt", "text-mode"],
    ["/a/LICENSE", "text-mode"],
  ])("%s opens in %s", (path, mode) => {
    expect(languageOfPath(path).mode).toBe(mode);
  });

  it("finds a language by its mode", () => {
    expect(languageOfMode("lisp-mode").label).toBe("Lisp");
    expect(languageOfMode("unknown-mode").mode).toBe("text-mode");
  });

  it("loads every language it names", async () => {
    for (const language of languages) {
      if (language.load) await expect(language.load()).resolves.toBeTruthy();
    }
  });
});
