# web-shell

Read `README.md` first: it names the parts and where they live.

## Commands

Run from the repo root with the stack up (`dev-compose up -d`). Never run node
or pnpm on the host, and never start the server outside the container.

- `dev-run pnpm test` runs vitest; `dev-run pnpm vitest run <path>` one folder
- `dev-run pnpm typecheck`
- `dev-run pnpm format`
- `dev-run pnpm build`, then `dev-run pnpm e2e` for the Playwright walks
- `dev-run pnpm check` is the whole gate

A new dependency is added with `dev-run pnpm add`, and its commit carries
`package.json`, `pnpm-lock.yaml` and the new `hash` in `nix/package.nix`. The
gate does not build the nix package: after a change to the lock file or to
`nix/`, run the `nix-build` of `README.md`, "Nix package".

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
