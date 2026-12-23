import type {
  Candidate,
  CandidateKind,
  CompletionRequest,
  CompletionResult,
} from "../../shared/completion";
import type { HistoryEntry } from "../../shared/protocol";
import { completionContext, quoteWord } from "../../shared/shell";

export interface FakeMachineOptions {
  delayFor(words: readonly string[]): number;
  failsFor(words: readonly string[]): boolean;
}

export interface FakeMachine {
  cwd: string;
  home: string;
  complete(request: CompletionRequest): Promise<CompletionResult>;
  searchHistory(query: string, limit: number): Promise<HistoryEntry[]>;
}

export const instantMachine: FakeMachineOptions = { delayFor: () => 0, failsFor: () => false };

export function fakeMachine(options: FakeMachineOptions = instantMachine): FakeMachine {
  return {
    cwd: home + "/src/web-shell",
    home,
    async complete(request) {
      const context = completionContext(request.line, request.cursor);
      const words = [...context.commandWords, context.word.unquoted];
      await pause(options.delayFor(words));
      if (options.failsFor(words)) throw new Error("the machine did not answer");
      const candidates = candidatesFor(
        context.position,
        context.commandWords,
        context.word.unquoted,
      );
      return {
        replaceStart: context.word.start,
        replaceEnd: request.cursor,
        candidates,
        truncated: false,
      };
    },
    async searchHistory(query, limit) {
      await pause(options.delayFor(["history"]));
      return pastLines
        .filter((line) => line.includes(query))
        .slice(0, limit)
        .map((line, index) => ({
          line,
          cwd: home + "/src/web-shell",
          targetId: "local",
          ranAt: Date.now() - index * 600_000,
          exitCode: 0,
        }));
    },
  };
}

type ArgKind = "files" | "directories" | "hosts" | "branches" | "remotes" | "images" | "containers";

interface FlagSpec {
  description: string;
  takes?: ArgKind | "text";
}

interface CommandSpec {
  description: string;
  subcommands?: Record<string, CommandSpec>;
  flags?: Record<string, string | FlagSpec>;
  positional?: ArgKind[][];
}

const home = "/home/demo";

const pastLines = [
  "git status",
  "git checkout main",
  "ls -la src",
  "docker compose up -d",
  "ssh build-01",
  "git log --oneline --graph",
  "grep -rn TODO src",
  "docker ps",
  "git push origin feature/composer",
  "cd src/web",
];

const gitBranches = ["main", "develop", "feature/composer", "feature/history", "release/1.2"];

const fileTree: Record<string, string[]> = {
  "": [
    "src/",
    "e2e/",
    "docs/",
    "dist/",
    "node_modules/",
    "AGENTS.md",
    "README.md",
    "compose.yaml",
    "Dockerfile.dev",
    "notes 2026.md",
    "package.json",
    "pnpm-lock.yaml",
    "tsconfig.json",
    "vite.config.ts",
  ],
  "src/": ["server/", "shared/", "web/"],
  "src/web/": ["lib/", "demo/", "index.html", "theme.css"],
  "src/web/lib/": ["composer/"],
  "src/server/": ["agent/", "http/", "session/", "main.ts"],
  "src/shared/": ["shell/", "completion.ts", "protocol.ts"],
  "docs/": ["design.md", "runbook.md"],
  "e2e/": ["composer.spec.ts", "login.spec.ts"],
};

const hosts: Record<string, string> = {
  "build-01": "CI runner, eu-west",
  "dev.example.org": "shared dev box",
  "pi.local": "raspberry pi on the shelf",
  "nas.local": "backups",
};

const images: Record<string, string> = {
  alpine: "5 MB",
  "node:22": "1.1 GB",
  "postgres:17": "430 MB",
  "nginx:stable": "190 MB",
};

const containers: Record<string, string> = {
  "web-shell-app-1": "Up 2 hours",
  "postgres-dev": "Up 3 days",
  "redis-cache": "Exited (0) 1 hour ago",
};

const variables: Record<string, string> = {
  HOME: home,
  PATH: "/usr/local/bin:/usr/bin:/bin",
  PWD: home + "/src/web-shell",
  SHELL: "/bin/bash",
  USER: "demo",
  EDITOR: "vim",
};

const filesAndDirectories: ArgKind[] = ["directories", "files"];

const commandSpecs: Record<string, CommandSpec> = {
  git: {
    description: "the stupid content tracker",
    flags: {
      "--version": "print the version",
      "--help": "show help",
      "-C": { description: "run as if started in a directory", takes: "directories" },
      "--no-pager": "do not pipe output into a pager",
    },
    subcommands: {
      add: {
        description: "Add file contents to the index",
        flags: { "-p": "pick hunks interactively", "-A": "all files", "-u": "tracked files only" },
        positional: [filesAndDirectories],
      },
      branch: {
        description: "List, create, or delete branches",
        flags: { "-a": "list all", "-d": "delete", "-D": "force delete", "-m": "rename" },
        positional: [["branches"]],
      },
      checkout: {
        description: "Switch branches or restore working tree files",
        flags: {
          "-b": { description: "create and check out a new branch", takes: "text" },
          "-B": { description: "create or reset a branch", takes: "text" },
          "--track": "set upstream",
          "--detach": "detach HEAD",
          "-f": "throw away local changes",
        },
        positional: [["branches", "files"]],
      },
      "cherry-pick": {
        description: "Apply the changes introduced by some existing commits",
        flags: { "-n": "do not commit", "-x": "record the origin", "--continue": "go on" },
        positional: [["branches"]],
      },
      clone: {
        description: "Clone a repository into a new directory",
        flags: { "--depth": "shallow" },
      },
      commit: {
        description: "Record changes to the repository",
        flags: {
          "-m": { description: "use the given message", takes: "text" },
          "-a": "stage modified and deleted files",
          "--amend": "replace the tip of the branch",
          "--no-edit": "keep the message",
          "--fixup": { description: "make a fixup commit", takes: "branches" },
        },
      },
      diff: {
        description: "Show changes between commits, commit and working tree, etc",
        flags: { "--staged": "against the index", "--stat": "diffstat", "--name-only": "names" },
        positional: [filesAndDirectories],
      },
      fetch: {
        description: "Download objects and refs from another repository",
        positional: [["remotes"]],
      },
      log: {
        description: "Show commit logs",
        flags: {
          "--oneline": "one line per commit",
          "--graph": "draw the history",
          "-n": { description: "limit the number of commits", takes: "text" },
          "-p": "show patches",
          "--stat": "diffstat",
        },
        positional: [["branches"]],
      },
      merge: {
        description: "Join two or more development histories together",
        positional: [["branches"]],
      },
      pull: {
        description: "Fetch from and integrate with another repository",
        positional: [["remotes"], ["branches"]],
      },
      push: {
        description: "Update remote refs along with associated objects",
        flags: { "-u": "set upstream", "--force-with-lease": "safe force", "--tags": "push tags" },
        positional: [["remotes"], ["branches"]],
      },
      rebase: {
        description: "Reapply commits on top of another base tip",
        flags: { "-i": "interactive", "--continue": "go on", "--abort": "give up" },
        positional: [["branches"]],
      },
      reset: {
        description: "Reset current HEAD to the specified state",
        positional: [["branches"]],
      },
      restore: { description: "Restore working tree files", positional: [filesAndDirectories] },
      stash: {
        description: "Stash the changes in a dirty working directory away",
        subcommands: {
          list: { description: "list stashes" },
          pop: { description: "apply and drop" },
          push: { description: "save changes" },
          drop: { description: "drop a stash" },
        },
      },
      status: {
        description: "Show the working tree status",
        flags: { "-s": "short", "-b": "branch" },
      },
      switch: {
        description: "Switch branches",
        flags: { "-c": { description: "create a branch", takes: "text" }, "--detach": "detach" },
        positional: [["branches"]],
      },
      tag: { description: "Create, list, delete or verify a tag object" },
    },
  },
  ls: {
    description: "list directory contents",
    flags: {
      "-l": "long listing",
      "-a": "include hidden",
      "-h": "human-readable sizes",
      "-t": "sort by time",
      "-r": "reverse order",
      "-R": "recursive",
      "-1": "one per line",
      "--color": "colour the output",
    },
    positional: [filesAndDirectories],
  },
  cd: { description: "change the working directory", positional: [["directories"]] },
  cat: {
    description: "concatenate files and print",
    flags: { "-n": "number lines" },
    positional: [filesAndDirectories],
  },
  less: { description: "page through text", positional: [filesAndDirectories] },
  grep: {
    description: "print lines that match patterns",
    flags: {
      "-r": "recursive",
      "-i": "ignore case",
      "-n": "line numbers",
      "-v": "invert",
      "-l": "file names",
      "-E": "extended regexp",
    },
    positional: [[], filesAndDirectories],
  },
  ssh: {
    description: "OpenSSH remote login client",
    flags: {
      "-p": { description: "port", takes: "text" },
      "-i": { description: "identity file", takes: "files" },
      "-L": { description: "local forward", takes: "text" },
      "-A": "forward the agent",
      "-v": "verbose",
    },
    positional: [["hosts"]],
  },
  docker: {
    description: "container engine",
    flags: {
      "--version": "print the version",
      "-H": { description: "daemon socket", takes: "text" },
    },
    subcommands: {
      ps: { description: "List containers", flags: { "-a": "show all", "-q": "only ids" } },
      run: {
        description: "Create and run a new container from an image",
        flags: {
          "-it": "interactive with a terminal",
          "--rm": "remove when it exits",
          "-d": "detach",
          "-p": { description: "publish a port", takes: "text" },
          "-v": { description: "bind mount a volume", takes: "text" },
          "--name": { description: "name the container", takes: "text" },
          "-e": { description: "set a variable", takes: "text" },
        },
        positional: [["images"], []],
      },
      exec: {
        description: "Execute a command in a running container",
        flags: { "-it": "interactive" },
        positional: [["containers"], []],
      },
      logs: {
        description: "Fetch the logs of a container",
        flags: { "-f": "follow", "--tail": "last lines" },
        positional: [["containers"]],
      },
      images: { description: "List images" },
      build: {
        description: "Build an image from a Dockerfile",
        flags: { "-t": { description: "tag", takes: "text" } },
        positional: [["directories"]],
      },
      compose: {
        description: "Define and run multi-container applications",
        subcommands: {
          up: {
            description: "Create and start containers",
            flags: { "-d": "detach", "--build": "build first" },
          },
          down: { description: "Stop and remove containers", flags: { "-v": "remove volumes" } },
          ps: { description: "List containers" },
          logs: { description: "View output from containers", flags: { "-f": "follow" } },
          restart: { description: "Restart service containers" },
        },
      },
      stop: { description: "Stop one or more running containers", positional: [["containers"]] },
      rm: { description: "Remove one or more containers", positional: [["containers"]] },
      pull: { description: "Download an image from a registry", positional: [["images"]] },
    },
  },
  echo: {
    description: "display a line of text",
    flags: { "-n": "no newline", "-e": "interpret escapes" },
  },
  make: { description: "maintain program dependencies" },
  vim: {
    description: "Vi IMproved, a programmer's text editor",
    positional: [filesAndDirectories],
  },
  htop: { description: "interactive process viewer" },
  curl: {
    description: "transfer a URL",
    flags: {
      "-s": "silent",
      "-L": "follow redirects",
      "-o": { description: "output file", takes: "files" },
    },
  },
  find: { description: "search for files in a directory hierarchy", positional: [["directories"]] },
  tail: {
    description: "output the last part of files",
    flags: { "-f": "follow", "-n": { description: "lines", takes: "text" } },
    positional: [filesAndDirectories],
  },
  mkdir: {
    description: "make directories",
    flags: { "-p": "make parents" },
    positional: [["directories"]],
  },
  rm: {
    description: "remove files or directories",
    flags: { "-r": "recursive", "-f": "force" },
    positional: [filesAndDirectories],
  },
  pnpm: { description: "fast, disk space efficient package manager" },
};

function candidatesFor(
  position: string,
  commandWords: readonly string[],
  typed: string,
): Candidate[] {
  if (position === "variable") return variableCandidates(typed);
  if (position === "command") return commandCandidates(typed);
  if (position === "redirect-target") return argumentCandidates(filesAndDirectories, typed);
  if (position !== "argument") return [];
  return argumentCandidatesAfter(commandWords, typed);
}

function commandCandidates(typed: string): Candidate[] {
  return Object.entries(commandSpecs)
    .filter(([name]) => name.startsWith(typed))
    .map(([name, spec]) => candidate(name, "command", spec.description, "commands"));
}

function argumentCandidatesAfter(commandWords: readonly string[], typed: string): Candidate[] {
  const [command, ...rest] = commandWords;
  const root = commandSpecs[command ?? ""];
  if (root === undefined) return argumentCandidates(filesAndDirectories, typed);
  let spec: CommandSpec = root;
  let positionalCount = 0;
  let awaitedByFlag: FlagSpec | null = null;
  for (const word of rest) {
    if (awaitedByFlag !== null) {
      awaitedByFlag = null;
      continue;
    }
    const subcommand = positionalCount === 0 ? spec.subcommands?.[word] : undefined;
    if (subcommand !== undefined) {
      spec = subcommand;
      continue;
    }
    const flag = flagOf(spec, word);
    if (flag?.takes !== undefined) awaitedByFlag = flag;
    else if (!word.startsWith("-")) positionalCount++;
  }
  if (awaitedByFlag !== null) {
    const takes = awaitedByFlag.takes!;
    return takes === "text" ? [] : argumentCandidates([takes], typed);
  }
  const flags = flagCandidates(spec, typed);
  if (typed.startsWith("-")) return flags;
  const subcommands =
    positionalCount === 0
      ? Object.entries(spec.subcommands ?? {})
          .filter(([name]) => name.startsWith(typed))
          .map(([name, sub]) => candidate(name, "subcommand", sub.description, "program"))
      : [];
  const positional = spec.positional ?? [];
  const kinds = positional[Math.min(positionalCount, positional.length - 1)] ?? [];
  return [...subcommands, ...flags, ...argumentCandidates(kinds, typed)];
}

function flagOf(spec: CommandSpec, word: string): FlagSpec | undefined {
  const flag = spec.flags?.[word];
  return typeof flag === "string" ? { description: flag } : flag;
}

function flagCandidates(spec: CommandSpec, typed: string): Candidate[] {
  return Object.entries(spec.flags ?? {})
    .filter(([name]) => name.startsWith(typed))
    .map(([name, flag]) =>
      candidate(name, "flag", typeof flag === "string" ? flag : flag.description, "program"),
    );
}

function argumentCandidates(kinds: readonly ArgKind[], typed: string): Candidate[] {
  return kinds.flatMap((kind) => {
    switch (kind) {
      case "files":
        return pathCandidates(typed, (name) => !name.endsWith("/"));
      case "directories":
        return pathCandidates(typed, (name) => name.endsWith("/"));
      case "hosts":
        return namedValues(hosts, "host", typed);
      case "images":
        return namedValues(images, "value", typed);
      case "containers":
        return namedValues(containers, "value", typed);
      case "remotes":
        return namedValues({ origin: "github", upstream: "the main repository" }, "value", typed);
      case "branches":
        return gitBranches
          .filter((branch) => branch.startsWith(typed))
          .map((branch) =>
            candidate(branch, "value", branch === "main" ? "current" : undefined, "program"),
          );
    }
  });
}

function pathCandidates(typed: string, keep: (name: string) => boolean): Candidate[] {
  const slash = typed.lastIndexOf("/");
  const directory = typed.slice(0, slash + 1);
  const leaf = typed.slice(slash + 1);
  return (fileTree[directory] ?? [])
    .filter((name) => keep(name) && name.startsWith(leaf))
    .map((name) => {
      const isDirectory = name.endsWith("/");
      return {
        insertText: quoteWord(directory + name),
        label: name,
        kind: isDirectory ? "directory" : "file",
        source: "files",
        appendSpace: !isDirectory,
      };
    });
}

function namedValues(
  values: Record<string, string>,
  kind: CandidateKind,
  typed: string,
): Candidate[] {
  return Object.entries(values)
    .filter(([name]) => name.startsWith(typed))
    .map(([name, description]) => candidate(name, kind, description, "program"));
}

function variableCandidates(typed: string): Candidate[] {
  return Object.entries(variables)
    .filter(([name]) => name.startsWith(typed))
    .map(([name, value]) => candidate("$" + name, "variable", value, "variables"));
}

function candidate(
  insertText: string,
  kind: CandidateKind,
  description: string | undefined,
  source: Candidate["source"],
): Candidate {
  return {
    insertText,
    label: insertText,
    kind,
    source,
    appendSpace: true,
    ...(description === undefined ? {} : { description }),
  };
}

function pause(ms: number): Promise<void> {
  return ms <= 0 ? Promise.resolve() : new Promise((resolve) => setTimeout(resolve, ms));
}
