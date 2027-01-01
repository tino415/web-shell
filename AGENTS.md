# web-shell

Read `README.md` first: it names the parts and where they live.

## Commands

The commands below run in the `app` container of `compose.yaml`, in
`/workspace`. Never run node or pnpm on the host, and never start the server
outside the container.

- `pnpm test` runs vitest; `pnpm vitest run <path>` one folder
- `pnpm typecheck`
- `pnpm format`
- `pnpm build`, then `pnpm e2e` for the Playwright walks
- `pnpm check` is the whole gate

A new dependency is added with `pnpm add`, and its commit carries
`package.json`, `pnpm-lock.yaml` and the new `hash` in `nix/package.nix`. The
gate does not build the nix package: after a change to the lock file or to
`nix/`, run the `nix-build` of `README.md`, "Nix package".

## The frame

- `src/web/lib/kernel/`: buffers, modes, keymaps, commands, the minibuffer
- `src/web/lib/lisp/`: the Lisp the commands and keys are written in
- `src/web/lib/lists/`: the lists that are buffers
- `src/web/lib/screen/`: the parts on screen: buffer host, echo area, sheets,
  key row
- `src/web/lib/text/`: text buffers. It reaches files only through the
  `MachineClient` of `src/web/lib/machine/`
- `src/web/lib/diagram/`: a Lisp text buffer drawn and changed as a diagram.
  It reads the text and runs nothing of it
- `src/web/lib/files/`: the Files sheet and the Files buffer, with `files.lisp`
  as its mode and keys. Each change either makes on disk is a shell line

`src/web/lib/shell/` joins the shell to it: `shell-feature.ts` its commands,
`shell.lisp` its mode and keys, `session-buffers.ts` its sessions,
`file-editor.ts` the text buffers, loaded after the shell is on screen,
`AppScreen.svelte` the screen. `Header.svelte` is the bar of every buffer, at
the bottom of a phone's screen and on top of a wide one, `MenuSheet.svelte` the
menu of commands and `MenuDrawer.svelte` the drawer of machines and settings.
The key row hides on a low screen in a shell, and in the other buffers only
where it would leave no room for a line.

## What this app is not

The app will not grow into a second Emacs. A new editor feature must be
something a shell line cannot do.

- No split windows. One buffer fills the screen.
- No language servers and no packages. Lisp loads from your init file only.
- No git screen, no org-mode, no mail.
- No search and replace across files. The shell buffer has `rg` and `sed`.
- No terminal buffer. A running program is a block.
- No promise to run Emacs Lisp. The Lisp is for your commands and keys.

## Rules

- The types in `src/shared/` and `src/server/target/target.ts` are the contract
  between the parts. A change to them is made on purpose and said in the commit.
- Names carry the meaning: no doc comments, and a comment only where the code
  cannot say why.
- A file reads top down, from the general function to the details.
- Tests sit beside the code as `<name>.test.ts`. A bug fix shows its test red
  first.
- A test that needs a machine uses the container it runs in: its bash, its
  bash-completion, a directory from `mktemp -d`.
- No person's name in a file, a test or a commit message.
- Commits carry no agent attribution.
- User input never reaches a shell unquoted. A value becomes a single argv
  element or goes through one quoting function with tests.
- The init file is the only Lisp from outside the build that runs unasked. No path,
  address, setting, opened file or line a program printed may lead to
  `editor.load`.
