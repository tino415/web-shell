import { StreamLanguage, type StreamParser } from "@codemirror/language";
import type { Extension } from "@codemirror/state";
import { baseName, extensionOf } from "../machine/paths";

export const textMode = "text-mode";
export const progMode = "prog-mode";

export interface Language {
  mode: string;
  label: string;
  extensions: readonly string[];
  fileNames?: readonly string[];
  load?: () => Promise<Extension>;
}

export const plainText: Language = { mode: textMode, label: "Text", extensions: [] };

export const languages: readonly Language[] = [
  {
    mode: "js-mode",
    label: "JavaScript",
    extensions: ["js", "mjs", "cjs", "jsx"],
    load: async () => (await import("@codemirror/lang-javascript")).javascript({ jsx: true }),
  },
  {
    mode: "typescript-mode",
    label: "TypeScript",
    extensions: ["ts", "mts", "cts", "tsx"],
    load: async () =>
      (await import("@codemirror/lang-javascript")).javascript({ jsx: true, typescript: true }),
  },
  {
    mode: "json-mode",
    label: "JSON",
    extensions: ["json", "jsonc", "webmanifest"],
    load: async () => (await import("@codemirror/lang-json")).json(),
  },
  {
    mode: "markdown-mode",
    label: "Markdown",
    extensions: ["md", "markdown"],
    load: async () => (await import("@codemirror/lang-markdown")).markdown(),
  },
  {
    mode: "html-mode",
    label: "HTML",
    extensions: ["html", "htm"],
    load: async () => (await import("@codemirror/lang-html")).html(),
  },
  {
    mode: "css-mode",
    label: "CSS",
    extensions: ["css"],
    load: async () => (await import("@codemirror/lang-css")).css(),
  },
  {
    mode: "python-mode",
    label: "Python",
    extensions: ["py", "pyw"],
    load: async () => (await import("@codemirror/lang-python")).python(),
  },
  {
    mode: "rust-mode",
    label: "Rust",
    extensions: ["rs"],
    load: async () => (await import("@codemirror/lang-rust")).rust(),
  },
  {
    mode: "go-mode",
    label: "Go",
    extensions: ["go"],
    load: async () => (await import("@codemirror/lang-go")).go(),
  },
  {
    mode: "java-mode",
    label: "Java",
    extensions: ["java"],
    load: async () => (await import("@codemirror/lang-java")).java(),
  },
  {
    mode: "c-mode",
    label: "C",
    extensions: ["c", "h"],
    load: async () => (await import("@codemirror/lang-cpp")).cpp(),
  },
  {
    mode: "c++-mode",
    label: "C++",
    extensions: ["cpp", "cc", "cxx", "hpp", "hh", "hxx"],
    load: async () => (await import("@codemirror/lang-cpp")).cpp(),
  },
  {
    mode: "sql-mode",
    label: "SQL",
    extensions: ["sql"],
    load: async () => (await import("@codemirror/lang-sql")).sql(),
  },
  {
    mode: "xml-mode",
    label: "XML",
    extensions: ["xml", "svg", "xsd", "xsl"],
    load: async () => (await import("@codemirror/lang-xml")).xml(),
  },
  {
    mode: "yaml-mode",
    label: "YAML",
    extensions: ["yaml", "yml"],
    load: async () => (await import("@codemirror/lang-yaml")).yaml(),
  },
  {
    mode: "elixir-mode",
    label: "Elixir",
    extensions: ["ex", "exs"],
    load: async () => (await import("codemirror-lang-elixir")).elixir(),
  },
  {
    mode: "sh-mode",
    label: "Shell",
    extensions: ["sh", "bash", "zsh"],
    fileNames: [".bashrc", ".bash_profile", ".zshrc", ".profile"],
    load: async () => legacy((await import("@codemirror/legacy-modes/mode/shell")).shell),
  },
  {
    mode: "toml-mode",
    label: "TOML",
    extensions: ["toml"],
    load: async () => legacy((await import("@codemirror/legacy-modes/mode/toml")).toml),
  },
  {
    mode: "dockerfile-mode",
    label: "Dockerfile",
    extensions: ["dockerfile"],
    fileNames: ["Dockerfile", "Containerfile"],
    load: async () => legacy((await import("@codemirror/legacy-modes/mode/dockerfile")).dockerFile),
  },
  {
    mode: "lisp-mode",
    label: "Lisp",
    extensions: ["lisp", "el"],
    load: loadLisp,
  },
  { mode: "init-file-mode", label: "Init file", extensions: [], load: loadLisp },
  { mode: "nix-mode", label: "Nix", extensions: ["nix"] },
  {
    mode: "ruby-mode",
    label: "Ruby",
    extensions: ["rb"],
    fileNames: ["Gemfile", "Rakefile"],
    load: async () => legacy((await import("@codemirror/legacy-modes/mode/ruby")).ruby),
  },
  {
    mode: "lua-mode",
    label: "Lua",
    extensions: ["lua"],
    load: async () => legacy((await import("@codemirror/legacy-modes/mode/lua")).lua),
  },
  {
    mode: "diff-mode",
    label: "Diff",
    extensions: ["diff", "patch"],
    load: async () => legacy((await import("@codemirror/legacy-modes/mode/diff")).diff),
  },
  {
    mode: "conf-mode",
    label: "Conf",
    extensions: ["ini", "properties", "cfg", "conf"],
    load: async () => legacy((await import("@codemirror/legacy-modes/mode/properties")).properties),
  },
];

export function languageOfPath(path: string): Language {
  const name = baseName(path);
  const byName = languages.find((language) => language.fileNames?.includes(name));
  if (byName) return byName;
  const extension = extensionOf(path);
  return languages.find((language) => language.extensions.includes(extension)) ?? plainText;
}

export function languageOfMode(mode: string): Language {
  return languages.find((language) => language.mode === mode) ?? plainText;
}

async function loadLisp(): Promise<Extension> {
  return legacy((await import("@codemirror/legacy-modes/mode/commonlisp")).commonLisp);
}

function legacy(parser: StreamParser<unknown>): Extension {
  return StreamLanguage.define(parser);
}
