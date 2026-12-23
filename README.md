# web-shell

A shell for the phone, served as a PWA. It is not a terminal emulator with a
keyboard bolted on: it has its own command loop, shows each command as a block,
and builds the command from tap menus fed by the machine's own completions.

## How it works

- **Session**: a directory, exported variables, aliases and functions, kept on
  the machine the session runs on. Each command line runs as a block of its own
  and leaves the session state behind for the next one.
- **Block**: one command line under a terminal of its own, with its output, exit
  status and duration. Several blocks can run side by side.
- **Target**: a machine. The server reaches it through a bash agent it starts
  there; on the local machine as a child process, on a remote one over ssh. The
  agent needs bash and nothing installed by hand.
- **Exploring**: on connect the agent reports the machine: its commands and
  which completion sources it has.
- **Completions**: asked from the target for the line typed so far:
  bash-completion, the program itself where it can answer (cobra), files. Every
  candidate has a kind, and the page groups them into a tap menu.

Bash on the target launches the programs: it expands the words, wires the pipes
and gives the program a terminal. The loop, the parser, the session and the
completion table are the shell's own.

## Layout

| Path                     | What                                                                                      |
| ------------------------ | ----------------------------------------------------------------------------------------- |
| `src/shared/`            | Types and code both sides use: wire protocol, completion types, the shell language parser |
| `src/server/agent/`      | The bash agent and its client                                                             |
| `src/server/target/`     | `Target`: local and ssh                                                                   |
| `src/server/completion/` | Turns a line and a cursor into candidates                                                 |
| `src/server/session/`    | Sessions, blocks, history                                                                 |
| `src/server/http/`       | HTTP, passkey login, the websocket                                                        |
| `src/web/`               | The Svelte page                                                                           |
| `e2e/`                   | Playwright walks, phone and desktop                                                       |

## Run

Everything runs in the repo's container. A web shell runs any command as the
account its server runs under, so do not start the server on a host you care
about without the login in front of it.

```
dev-compose up -d
dev-run pnpm install
dev-run pnpm build
dev-run pnpm start            # http://localhost:7482
dev-run node dist/server/main.js enroll   # prints a one-time code for /enroll
```

Settings, all environment variables: `WEB_SHELL_HOME` (default
`~/.local/share/web-shell`), `WEB_SHELL_LISTEN` (default `127.0.0.1:7482`),
`WEB_SHELL_ORIGIN` (the address the browser uses; the passkey is bound to its
host), `WEB_SHELL_MACHINE_NAME` (the name the page shows for the local machine;
default its host name).

## Gate

```
dev-run pnpm check
```
